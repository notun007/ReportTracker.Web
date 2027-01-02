import { SidebarNavigationComponent } from './sidebar-navigation.component';
import { AdministrationScreen, readSidebarState, sidebarStorageKey } from './sidebar-menu';
import { ComponentTeamsComponent } from './component-teams.component';
import { CoordinatorReportsComponent } from './coordinator-reports.component';
import { CommonModule } from '@angular/common';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, computed, effect, inject, signal, viewChild } from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { DashboardService, SessionService, apiError } from './dashboard.service';
import { DashboardSummary, Obligation, SendingHistory } from './dashboard.models';
import { SignInComponent } from './sign-in.component';
import { WorkspaceSetupComponent } from './workspace-setup.component';
import { AdministrationComponent } from './administration.component';
import { ObligationOperationsComponent } from './obligation-operations.component';
import { SubmissionReadinessDetailsComponent } from './submission-readiness-details.component';
import { OperationsPagesComponent } from './operations-pages.component';
import { NotificationService } from './notification.service';

const dhakaDeadlineDate = new Intl.DateTimeFormat('sv-SE', { dateStyle: 'short', timeZone: 'Asia/Dhaka' });

function incomingDeadlineBucket(dueAtUtc: string, today: string) {
  const deadline = Date.parse(dueAtUtc);
  if (!Number.isFinite(deadline)) return '';
  const date = dhakaDeadlineDate.format(deadline);
  return date === today ? 'today' : date < today ? 'past' : 'future';
}

@Component({
  imports: [SidebarNavigationComponent, CommonModule, FormsModule, SignInComponent, WorkspaceSetupComponent, AdministrationComponent, ComponentTeamsComponent, CoordinatorReportsComponent, ObligationOperationsComponent, SubmissionReadinessDetailsComponent, OperationsPagesComponent],
  selector: 'app-root', styleUrl: './app.scss', templateUrl: './app.html'
})
export class App {
  protected readonly session = inject(SessionService);
  protected readonly notifications = inject(NotificationService);
  private readonly api = inject(DashboardService);
  protected readonly ready = signal(false);
  protected readonly dashboard = signal<DashboardSummary | null>(null);
  protected readonly loading = signal(false);
  protected readonly error = signal('');
  protected readonly view = signal('Reporting Overview');
  protected readonly activeFilter = signal('All');
  protected readonly divisionFilter = signal('All divisions');
  protected readonly reportFilter = signal('All reports');
  protected readonly periodFilter = signal('');
  protected readonly ownerFilter = signal('All owners');
  protected readonly deadlineFilter = signal('All dates');
  protected readonly navCollapsed = signal(window.innerWidth <= 760);
  protected readonly selected = signal<Obligation | null>(null);
  protected readonly historyRow = signal<Obligation | null>(null);
  protected readonly operationsRow = signal<Obligation | null>(null);
  protected readonly readinessRow = signal<Obligation | null>(null);
  protected readonly history = signal<SendingHistory[]>([]);
  protected readonly historyLoading = signal(false);
  protected readonly historyError = signal('');
  protected readonly toast = signal('');
  protected readonly saving = signal(false);
  protected readonly recordError = signal('');
  protected readonly search = signal('');
  private readonly recordDialog = viewChild<ElementRef<HTMLDialogElement>>('recordDialog');
  private readonly historyDialog = viewChild<ElementRef<HTMLDialogElement>>('historyDialog');
  private readonly operationsDialog = viewChild<ElementRef<HTMLDialogElement>>('operationsDialog');
  private readonly readinessDialog = viewChild<ElementRef<HTMLDialogElement>>('readinessDialog');
  protected form = this.emptyForm();
  protected readonly today = new Intl.DateTimeFormat('en-GB', { dateStyle: 'full', timeZone: 'Asia/Dhaka' }).format(new Date());
  protected readonly navigationGroups = computed(() => this.session.user()?.navigation ?? []);
  private readonly navigationItems = computed(() => this.navigationGroups().flatMap(group => group.items));
  private readonly activeItem = computed(() => this.navigationItems().find(item => item.title === this.view()));
  protected readonly viewLabel = computed(() => this.activeItem()?.label ?? this.view());
  protected readonly administrationScreen = computed(() => this.activeItem()?.administrationScreen ?? null);
  protected readonly administrationView = computed(() => this.administrationScreen() !== null);
  protected administrationSelected(screen: AdministrationScreen) {
    if (this.administrationScreen() === screen) return;
    const item = this.navigationItems().find(item => item.administrationScreen === screen);
    if (item) this.navigate(item.title);
  }
  protected readonly divisions = computed(() => [...new Map((this.dashboard()?.upcoming ?? []).filter(row => row.divisionId && row.division).map(row => [row.divisionId, { id: row.divisionId, name: row.division }])).values()].sort((a, b) => a.name.localeCompare(b.name)));
  protected readonly reports = computed(() => {
    const reports = new Map((this.dashboard()?.upcoming ?? []).map(row =>
      [row.reportId || row.report, { id: row.reportId || row.report, name: row.report, code: row.reportCode }]));
    return [...reports.values()].sort((a, b) => a.name.localeCompare(b.name));
  });
  protected readonly owners = computed(() => this.unique((this.dashboard()?.upcoming ?? []).map(row => row.owner.split('·')[0].trim())));
  protected readonly incomingView = computed(() => ['Incoming Components','Incoming Readiness'].includes(this.view()));
  protected readonly splitComponentColumns = computed(() =>
    this.view() === 'Component Submission' || this.incomingView());
  protected readonly coordinatorDirectoryView = computed(() => ['Report Profile','Reporting Cycles','Submission Recipient'].includes(this.view()));
  private readonly incomingRows = computed(() => (this.dashboard()?.upcoming ?? [])
    .filter(row => row.type === 'Internal' && (this.view() === 'Incoming Readiness' ? row.isCoordinatorVisible : row.isAssignedReceiver)));
  protected readonly coordinatorViewOnly = computed(() => {
    return this.session.can('coordinateReports') && !this.session.can('operateSubmissions');
  });
  protected readonly incomingReports = computed(() => {
    const reports = new Map(this.incomingRows().map(row =>
      [row.reportId, { id: row.reportId, name: row.report, code: row.reportCode }]));
    return [...reports.values()].sort((a, b) =>
      (a.code ? a.code + ' — ' + a.name : a.name).localeCompare(b.code ? b.code + ' — ' + b.name : b.name));
  });
  protected readonly incomingPeriods = computed(() => {
    const reportId = this.reportFilter();
    const periods = new Map<string, { id: string; label: string; start: string }>();
    for (const row of this.incomingRows()) {
      if (row.reportId === reportId && !periods.has(row.cycleId)) {
        periods.set(row.cycleId, { id: row.cycleId, label: row.period, start: row.periodStart || row.dueAtUtc.slice(0, 10) });
      }
    }
    return [...periods.values()].sort((a, b) => b.start.localeCompare(a.start) || a.label.localeCompare(b.label));
  });
  protected readonly filtered = computed(() => {
    const filter = this.activeFilter(); const term = this.search().trim().toLowerCase(); const view = this.view();
    const incoming = this.incomingView();
    const report = this.reportFilter();
    const period = this.periodFilter();
    const deadline = this.deadlineFilter();
    const today = incoming && deadline !== 'All dates' ? dhakaDeadlineDate.format(new Date()) : '';
    const rows = (incoming ? this.incomingRows() : this.dashboard()?.upcoming ?? []).filter(row =>
      (view !== 'Component Submission' || (row.type === 'Internal' && (row.isAssignedToMe || row.canRecordSending || row.isCoordinatorVisible))) &&
      (!['Submission Readiness', 'Main Report Submission'].includes(view) || row.type === 'BB') &&
      (filter === 'All' || (filter === 'My Pending' && row.isAssignedToMe && row.sendingStatus !== 'Sent') || row.timeliness === filter || row.type === filter || row.sendingStatus === filter ||
        (filter === 'Evidence Pending' && ['Missing', 'Provided', 'Rejected'].includes(row.evidenceStatus))) &&
      (this.divisionFilter() === 'All divisions' || row.divisionId === this.divisionFilter()) &&
      (report === 'All reports' || (incoming ? row.reportId : row.reportId || row.report) === report) &&
      (!incoming || !period || row.cycleId === period) &&
      (this.ownerFilter() === 'All owners' || row.owner.startsWith(this.ownerFilter())) &&
      (deadline === 'All dates' || (incoming ? incomingDeadlineBucket(row.dueAtUtc, today) : row.timeliness) === deadline) &&
      (!term || `${row.report} ${row.obligation} ${row.owner} ${row.period}`.toLowerCase().includes(term)));
    return view === 'Component Submission' || view === 'Main Report Submission' ? rows.reverse() : rows;
  });
  protected readonly maxPerformance = computed(() => Math.max(1, ...(this.dashboard()?.performance.map(x => x.count) ?? [])));
  constructor() {
    effect(() => { const element = this.recordDialog()?.nativeElement; if (this.selected() && element && !element.open) element.showModal(); });
    effect(() => { const element = this.historyDialog()?.nativeElement; if (this.historyRow() && element && !element.open) element.showModal(); });
    effect(() => { const element = this.operationsDialog()?.nativeElement; if (this.operationsRow() && element && !element.open) element.showModal(); });
    effect(() => { const element = this.readinessDialog()?.nativeElement; if (this.readinessRow() && element && !element.open) element.showModal(); });
    this.loadSession();
  }
  protected loadSession() {
    this.ready.set(false); this.error.set('');
    this.session.load().subscribe({ next: () => { const user = this.session.user();
      if (user) {
        const saved = readSidebarState(user.id);
        const allowed = this.navigationGroups().some(group => group.items.some(item => item.title === saved?.activeView));
        this.openView(allowed && saved ? saved.activeView : this.defaultView());
        this.reload();
      }
      this.ready.set(true); }, error: error => { this.ready.set(true); this.error.set(apiError(error)); } });
  }
  protected signedIn() {
    try { localStorage.removeItem(sidebarStorageKey(this.session.user()?.id ?? '')); } catch { /* Storage is optional. */ }
    this.openView(this.defaultView()); this.reload();
  }
  private defaultView() {
    const items = this.navigationGroups().flatMap(group => group.items);
    return items.find(item => item.title === 'Reporting Overview')?.title ?? items[0]?.title ?? '';
  }
  protected reload() {
    this.loading.set(true); this.error.set('');
    this.api.getDashboard().subscribe({ next: data => { this.dashboard.set(data); this.loading.set(false); }, error: error => { this.loading.set(false); this.error.set(apiError(error)); if (error instanceof HttpErrorResponse && error.status === 401) this.session.user.set(null); } });
  }
  protected navigate(view: string) { if (!this.navigationGroups().some(group => group.items.some(item => item.title === view))) return; this.openView(view); if (window.innerWidth <= 760) this.navCollapsed.set(true); }
  private openView(view: string) {
    this.view.set(view);
    this.clearFilters();
    if (view === 'Main Report Submission') this.activeFilter.set('Not Sent');
  }
  protected setFilter(filter: string) { this.activeFilter.set(filter); }
  protected setReportFilter(report: string) {
    this.reportFilter.set(report);
    this.periodFilter.set('');
  }
  protected clearFilters() { this.search.set(''); this.activeFilter.set('All'); this.divisionFilter.set('All divisions'); this.setReportFilter('All reports'); this.ownerFilter.set('All owners'); this.deadlineFilter.set('All dates'); }
  protected openRecord(row: Obligation) { if (this.incomingView() || this.view() === 'Submission Readiness' || this.view() === 'Report Register' || !row.canRecordSending || (row.type === 'BB' && !row.isReadyForSubmission)) return; this.form = { ...this.emptyForm(), recipient: row.recipient }; this.recordError.set(''); this.selected.set(row); }
  protected closeRecord(event?: Event) { if (this.saving()) { event?.preventDefault(); return; } this.selected.set(null); }
  protected saveRecord(form: NgForm) {
    const row = this.selected(); if (!row || form.invalid || this.saving()) return;
    this.saving.set(true); this.recordError.set('');
    const recipient = row.type === 'Internal' ? row.recipient : this.form.recipient;
    this.api.recordSending(row.id, { recipient: recipient.trim(), channel: this.form.channel,
      actualSentAtUtc: new Date(this.form.actualSentLocal + '+06:00').toISOString(), reference: this.form.reference.trim() || null,
      isPartial: this.form.isPartial, scopeNames: this.form.isPartial ? this.form.scopeNames.split(',').map(x => x.trim()).filter(Boolean) : null,
      trackingRemarks: this.form.trackingRemarks.trim() || null, rowVersion: row.rowVersion
    }).subscribe({ next: () => { this.saving.set(false); this.closeRecord(); this.notify('Sending record saved.'); this.reload(); }, error: error => { this.saving.set(false); this.recordError.set(apiError(error)); } });
  }
  protected openHistory(row: Obligation) {
    this.history.set([]); this.historyError.set(''); this.historyLoading.set(true); this.historyRow.set(row);
    this.api.history(row.id).subscribe({ next: data => { if (this.historyRow()?.id === row.id) { this.history.set(data); this.historyLoading.set(false); } }, error: error => { this.historyLoading.set(false); this.historyError.set(apiError(error)); } });
  }
  protected openOperations(row: Obligation) {
    if (this.view() === 'Submission Readiness') return;
    this.operationsRow.set(row);
  }
  protected closeOperations() { this.operationsRow.set(null); }
  protected logout() { this.session.logout().subscribe({ next: () => { this.dashboard.set(null); this.selected.set(null); this.historyRow.set(null); }, error: error => this.error.set(apiError(error)) }); }
  protected statusClass(value: string) { return value.toLowerCase().replaceAll(' ', '-'); }
  protected readinessPercent(row: Obligation) { return row.requiredComponentCount ? Math.round(row.completedComponentCount / row.requiredComponentCount * 100) : 0; }
  private notify(message: string) { this.toast.set(message); window.setTimeout(() => this.toast.set(''), 4000); }
  private unique(values: string[]) { return [...new Set(values)].sort((a, b) => a.localeCompare(b)); }
  private emptyForm() { return { recipient: '', channel: 'Portal', actualSentLocal: '', reference: '', isPartial: false, scopeNames: '', trackingRemarks: '' }; }
}


