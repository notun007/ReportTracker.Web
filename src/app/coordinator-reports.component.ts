import { DatePipe } from '@angular/common';
import { Component, DestroyRef, OnInit, computed, inject, input, signal } from '@angular/core';
import { takeUntilDestroyed, toObservable, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Observable, catchError, map, of, startWith, switchMap } from 'rxjs';
import { CoordinatorReportProfile, ReportDefinition, ReportingCycle } from './dashboard.models';
import { DashboardService, apiError } from './dashboard.service';
import { ReportProfileComponent } from './report-profile.component';

type Details = { key: string; loading?: boolean; error?: string; profile?: CoordinatorReportProfile; cycles?: ReportingCycle[] };

@Component({
  selector: 'app-coordinator-reports',
  imports: [DatePipe, FormsModule, ReportProfileComponent],
  styles: [`
    :host { display:grid; gap:12px; min-width:0; }
    .report-selector { display:flex; flex-wrap:wrap; align-items:center; gap:12px; }
    .report-selector select { width:min(100%,420px); }
    .periods { display:grid; gap:10px; }
    .periods details { border:1px solid var(--line); border-radius:6px; padding:10px; }
    .periods summary { cursor:pointer; font-weight:600; }
    .periods .table-wrap { margin-top:10px; }
    .period-dates { display:block; color:var(--muted); margin:6px 0; }
  `],
  template: `
    @if (error()) {
      <div class="error-banner" role="alert">{{ error() }} <button type="button" (click)="load()">Retry</button></div>
    } @else if (loading()) {
      <p role="status">Loading reports…</p>
    } @else if (!reports().length) {
      <p>No reports are assigned to your coordinator role.</p>
    } @else {
      <label class="setup-card report-selector">Report
        <select [ngModel]="reportId()" (ngModelChange)="reportId.set($event)">
          @for (report of reports(); track report.id) { <option [value]="report.id">{{ report.code }} — {{ report.name }}</option> }
        </select>
      </label>
      @if (selected(); as report) {
        @if (details(); as data) {
          @if (data.loading || data.key !== report.id + ':' + page()) {
            <p role="status">Loading report details…</p>
          } @else if (data.error) {
            <div class="error-banner" role="alert">{{ data.error }} <button type="button" (click)="retryDetails()">Retry</button></div>
          } @else if (page() === 'Report Profile' && data.profile) {
            <app-report-profile [report]="report" [lookups]="data.profile.lookups" [recipients]="data.profile.recipients" />
            <section class="tracker-panel" aria-label="Named responsibilities">
              <div class="panel-heading"><h3>Named responsibilities</h3></div>
              <div class="table-wrap"><table>
                <thead><tr><th>Responsibility</th><th>Primary assignee</th><th>Alternate assignee</th></tr></thead>
                <tbody>@for (item of data.profile.responsibilities; track item.id) {
                  <tr><td>{{ item.role }}</td><td>{{ item.primary || 'Unassigned' }}</td><td>{{ item.alternate || '—' }}</td></tr>
                } @empty { <tr><td colspan="3" class="empty">No named responsibilities assigned.</td></tr> }</tbody>
              </table></div>
            </section>
          } @else if (page() === 'Submission Recipient' && data.profile) {
            <section class="setup-card" aria-label="Submission destination">
              <h3>{{ data.profile.recipients[0]?.name || report.bbRecipient || 'Recipient not configured' }}</h3>
              <h4>Recipient departments</h4>
              @if (data.profile.recipients[0]; as recipient) {
                @if (recipient.departments.length) {
                  <ul>@for (department of recipient.departments; track department.id) { <li>{{ department.name }}</li> }</ul>
                } @else { <p>No departments configured.</p> }
              } @else { <p>No departments configured.</p> }
            </section>
          } @else if (page() === 'Reporting Cycles' && data.cycles) {
            <section class="setup-card periods" aria-label="Saved reporting cycles">
              @for (cycle of data.cycles; track cycle.id) {
                <details>
                  <summary>{{ cycle.periodLabel }} · {{ cycle.obligations.length }} tasks</summary>
                  <span class="period-dates">{{ cycle.periodStart }} to {{ cycle.periodEnd }}</span>
                  <div class="table-wrap"><table>
                    <thead><tr><th>Task</th><th>Division</th><th>Primary assignee</th><th>Recipient</th><th>Deadline (Asia/Dhaka)</th></tr></thead>
                    <tbody>@for (task of cycle.obligations; track $index) {
                      <tr><td>{{ task.name }}</td><td>{{ task.divisionName }}</td><td>{{ task.primaryAssigneeName || 'Unassigned' }}</td><td>{{ task.recipient }}</td><td>{{ task.dueAtUtc | date:'dd MMM y, HH:mm':'+0600' }}</td></tr>
                    } @empty { <tr><td colspan="5" class="empty">No tasks saved for this cycle.</td></tr> }</tbody>
                  </table></div>
                </details>
              } @empty { <p>No reporting cycles have been saved for this report.</p> }
            </section>
          }
        }
      }
    }
  `
})
export class CoordinatorReportsComponent implements OnInit {
  readonly page = input.required<string>();
  private readonly api = inject(DashboardService);
  private readonly destroy = inject(DestroyRef);
  private readonly detailAttempt = signal(0);
  protected readonly reports = signal<ReportDefinition[]>([]);
  protected readonly reportId = signal('');
  protected readonly loading = signal(true);
  protected readonly error = signal('');
  protected readonly selected = computed(() => this.reports().find(x => x.id === this.reportId()));
  private readonly detailQuery = computed(() => ({ id: this.reportId(), page: this.page(), attempt: this.detailAttempt() }));
  protected readonly details = toSignal(toObservable(this.detailQuery).pipe(switchMap(({ id, page }) => {
    const key = id + ':' + page;
    if (!id) return of<Details>({ key });
    const request: Observable<Details> = page === 'Reporting Cycles'
      ? this.api.cycles(id).pipe(map(cycles => ({ key, cycles })))
      : this.api.coordinatorProfile(id).pipe(map(profile => ({ key, profile })));
    return request.pipe(startWith<Details>({ key, loading: true }), catchError(error => of<Details>({ key, error: apiError(error) })));
  })));

  ngOnInit() { this.load(); }
  protected retryDetails() { this.detailAttempt.update(attempt => attempt + 1); }

  protected load() {
    this.loading.set(true);
    this.error.set('');
    this.api.coordinatedReports().pipe(takeUntilDestroyed(this.destroy)).subscribe({
      next: reports => {
        this.reports.set(reports);
        this.reportId.set(reports[0]?.id ?? '');
        this.loading.set(false);
      },
      error: error => { this.error.set(apiError(error)); this.loading.set(false); }
    });
  }
}
