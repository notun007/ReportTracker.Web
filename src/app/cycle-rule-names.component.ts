import { Component, DestroyRef, OnInit, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Subscription } from 'rxjs';
import { DashboardService, apiError } from './dashboard.service';
import { CycleRuleNameItem, CycleRulePreviewItem, Weekday, weekdays } from './dashboard.models';

@Component({
  selector: 'app-cycle-rule-names',
  host: { class: 'cycle-rules-screen' },
  imports: [FormsModule],
  template: `
    <nav class="report-tabbar" aria-label="Reporting cycle rule views">
      <button type="button" [attr.aria-current]="view() === 'regular' ? 'page' : null"
        (click)="view.set('regular')">Regular rules</button>
      <button type="button" [attr.aria-current]="view() === 'named' ? 'page' : null"
        (click)="view.set('named')">Custom rules</button>
      <button type="button" [attr.aria-current]="view() === 'names' ? 'page' : null"
        (click)="view.set('names')">Rule names</button>
    </nav>
    @if (view() === 'regular') {
      <ng-content />
    } @else {
      <section class="setup-card entry-card report-inline-layout cycle-rule-entry">
        <h2>{{ view() === 'names' ? 'Add rule name' : 'Configure custom rule' }}</h2>
        @if (error()) {
          <div class="error-banner" role="alert">{{ error() }}
            @if (directory() === null) { <button type="button" (click)="load()">Retry</button> }
          </div>
        }
        @if (message()) { <p role="status">{{ message() }}</p> }
        <form class="report-inline-fields" (ngSubmit)="view() === 'names' ? addName() : configure()">
          <label class="report-field"><span>Reporting frequency</span>
            <select aria-label="Reporting frequency" name="frequency" [ngModel]="frequency()" (ngModelChange)="selectFrequency($event)"
              [disabled]="saving() || directory() === null" required>
              <option value="">Choose a frequency</option>
              @for (item of frequencies(); track item.frequency) {
                <option [value]="item.frequency">{{ frequencyLabel(item.frequency) }}</option>
              }
            </select>
          </label>
          @if (view() === 'names') {
            <label class="report-field"><span>Rule name</span>
              <input name="ruleName" [(ngModel)]="name" maxlength="100" required [disabled]="!frequency() || saving()">
            </label>
            <div class="setup-actions"><button class="primary" type="submit"
              [disabled]="!frequency() || !name.trim() || saving()">Save rule name</button></div>
          } @else {
            <label class="report-field"><span>Rule name</span>
              <select aria-label="Rule name" name="rule" [ngModel]="ruleId()" (ngModelChange)="selectRule($event)"
                [disabled]="!frequency() || saving()" required>
                <option value="">Choose a rule name</option>
                @for (rule of visibleRules(); track rule.id) {
                  @if (rule.id) { <option [value]="rule.id">{{ rule.name }}</option> }
                }
              </select>
            </label>
            @if (selectedRule(); as rule) {
              @if (frequency() === 'Weekly' && rule.calculation !== 'Regular') {
                <label class="report-field"><span>Start weekday</span>
                  <select aria-label="Start weekday" name="startWeekday" [(ngModel)]="startWeekday" (ngModelChange)="clearPreview()" [disabled]="!!rule.calculation || saving()" required>
                    <option [ngValue]="null">Choose a weekday</option>
                    @for (weekday of weekdays; track weekday) { <option [ngValue]="weekday">{{ weekday }}</option> }
                  </select>
                </label>
                <label class="report-field"><span>Days after start</span>
                  <input aria-label="Days after start" name="daysAfterStart" type="number" min="0" max="365" step="1"
                    [(ngModel)]="daysAfterStart" (ngModelChange)="clearPreview()" [disabled]="!!rule.calculation || saving()" required>
                </label>
              } @else {
                <p>Uses Regular Rule dates.</p>
              }
              @let showPreview = frequency() === 'Weekly' && rule.calculation !== 'Regular';
              @if (showPreview || !rule.calculation) {
                <div class="setup-actions rule-actions">
                  @if (showPreview) {
                    <button class="secondary" type="button" aria-haspopup="dialog"
                      [disabled]="saving() || (!rule.calculation && !canConfigure())"
                      (click)="previewDialog.showModal(); previewMonth(month())">Month-wise preview</button>
                  }
                  @if (!rule.calculation) {
                    <button class="primary" type="submit" [disabled]="!canConfigure()">Save rule</button>
                  }
                </div>
              }
            }
          }
        </form>
        @if (view() === 'names' && frequency()) {
          <div class="table-wrap"><table aria-label="Rule names for selected frequency">
            <thead><tr><th>Rule name</th><th>Status</th></tr></thead>
            <tbody>
              @for (rule of visibleRules(); track rule.id) {
                <tr><td>{{ rule.name }}</td><td>{{ rule.isDefault ? 'Default' : rule.calculation ? 'Configured' : 'Awaiting configuration' }}</td></tr>
              }
            </tbody>
          </table></div>
        }
      </section>
    }

    <dialog #previewDialog class="modal cycle-preview-dialog" aria-labelledby="cycle-preview-title"
      (close)="clearPreview()">
      <div class="preview-header">
        <div>
          <h2 id="cycle-preview-title">Month-wise preview</h2>
          <p>{{ selectedRule()?.name }}</p>
        </div>
        <button class="secondary" type="button" aria-label="Close preview" autofocus (click)="previewDialog.close()">Close</button>
      </div>
      <div class="preview-body">
        <p>Each cycle starts the day after the previous one ends. The cycle's start date determines its reporting month.</p>
        <div class="preview-controls">
          <label class="report-field"><span>Effective from for preview</span>
            <input aria-label="Effective from for preview" type="date" name="effectiveFrom"
              [ngModel]="effectiveFrom()" (ngModelChange)="changeEffectiveFrom($event)">
          </label>
          <label class="report-field"><span>Preview start month</span>
            <input aria-label="Preview start month" type="month" name="month"
              [ngModel]="month()" (ngModelChange)="previewMonth($event)">
          </label>
          <label class="report-field"><span>Months to show</span>
            <select aria-label="Months to show" name="monthCount" [ngModel]="monthCount()" (ngModelChange)="changeMonthCount($event)">
              @for (count of previewMonthCounts; track count) {
                <option [ngValue]="count">{{ count }} {{ count === 1 ? 'month' : 'months' }}</option>
              }
            </select>
          </label>
        </div>
        @if (previewLoading()) { <p role="status">Loading cycle preview…</p> }
        @if (previewError()) { <p role="alert">{{ previewError() }} <button type="button" (click)="previewMonth(month())">Retry</button></p> }
        @if (previewLoaded()) {
          <div class="table-wrap"><table aria-label="Weekly rule cycle preview">
            <thead><tr><th scope="col">Cycle</th><th scope="col">Start date</th><th scope="col">End date</th></tr></thead>
            @for (group of monthGroups(); track group.key) {
              <tbody>
                <tr class="preview-month-heading"><th scope="rowgroup" colspan="3">{{ group.label }}</th></tr>
                @for (period of group.periods; track period.periodStart) {
                  <tr><td>{{ period.cycleNumber }}</td><td>{{ period.periodStart }}</td><td>{{ period.periodEnd }}</td></tr>
                } @empty {
                  <tr><td colspan="3">No cycles start in this month.</td></tr>
                }
              </tbody>
            }
          </table></div>
        }
      </div>
    </dialog>
  `,
  styles: [`
    .report-tabbar { margin-bottom: 12px; }
    .report-tabbar button[aria-current="page"] {
      background: #e0edfb;
      font-weight: 700;
    }
    .cycle-rule-entry .table-wrap, .preview-body .table-wrap { margin-top: 16px; }
    .preview-controls { display: grid; grid-template-columns: repeat(auto-fit, minmax(170px, 1fr)); gap: 12px; max-width: 720px; }
    .rule-actions { flex-wrap: wrap; }
    .cycle-preview-dialog {
      width: min(1100px, calc(100vw - 32px));
      max-width: none;
      max-height: calc(100dvh - 32px);
      border-radius: 16px;
      color: #000;
      font-size: 16px;
      background: white;
      box-shadow: 0 18px 64px #07172855;
    }
    .cycle-preview-dialog[open] { display: flex; flex-direction: column; overflow: hidden; }
    .preview-header {
      display: flex; justify-content: space-between; align-items: center; gap: 16px;
      padding: 16px 24px; border-bottom: 1px solid var(--line);
    }
    .preview-header h2 { margin: 0; font-size: 23px; }
    .preview-header p { margin: 4px 0 0; }
    .preview-body { padding: 16px 24px 24px; overflow: auto; }
    .preview-body > p:first-child { margin-top: 0; }
    .preview-body table { width: 100%; min-width: 18rem; }
    .cycle-preview-dialog :is(label, th, td) { font-size: 14px; }
    .preview-controls :is(input, select) { font-size: 16px; }
    .cycle-preview-dialog button { font-size: 15px; }
    @media (max-width: 540px) {
      .cycle-preview-dialog { width: calc(100vw - 16px); max-height: calc(100dvh - 16px); }
      .preview-header, .preview-body { padding-inline: 16px; }
      .preview-controls { grid-template-columns: 1fr; }
    }
    .preview-month-heading th { background: #eaf2fc; }
  `]
})
export class CycleRuleNamesComponent implements OnInit {
  private readonly api = inject(DashboardService);
  private readonly destroyRef = inject(DestroyRef);
  readonly view = signal<'regular' | 'names' | 'named'>('regular');
  readonly directory = signal<CycleRuleNameItem[] | null>(null);
  readonly frequency = signal('');
  readonly frequencies = computed(() => (this.directory() ?? []).filter(rule => rule.isDefault));
  readonly visibleRules = computed(() => (this.directory() ?? []).filter(rule => rule.frequency === this.frequency()));
  readonly ruleId = signal('');
  readonly selectedRule = computed(() => this.visibleRules().find(rule => rule.id === this.ruleId()));
  readonly month = signal(new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Dhaka', year: 'numeric', month: '2-digit' }).format(new Date()));
  readonly effectiveFrom = signal(this.month() + '-01');
  readonly previewMonthCounts = [1, 3, 6, 12];
  readonly monthCount = signal(3);
  readonly previewLoaded = signal(false);
  readonly previewLoading = signal(false);
  readonly periods = signal<CycleRulePreviewItem[]>([]);
  private previewRequest?: Subscription;
  private readonly monthLabel = new Intl.DateTimeFormat('en', { month: 'long', year: 'numeric', timeZone: 'UTC' });
  readonly monthGroups = computed(() => {
    const start = new Date(this.month() + '-01T00:00:00Z');
    const byMonth = new Map<string, CycleRulePreviewItem[]>();
    for (const period of this.periods()) {
      const key = period.periodStart.slice(0, 7);
      if (!byMonth.has(key)) byMonth.set(key, []);
      byMonth.get(key)!.push(period);
    }
    return Array.from({ length: this.monthCount() }, (_, index) => {
      const date = new Date(start);
      date.setUTCMonth(start.getUTCMonth() + index);
      const key = date.toISOString().slice(0, 7);
      return { key, label: this.monthLabel.format(date), periods: byMonth.get(key) ?? [] };
    });
  });
  readonly previewError = signal('');
  readonly saving = signal(false);
  readonly error = signal('');
  readonly message = signal('');
  name = '';
  startWeekday: Weekday | null = null;
  readonly weekdays = weekdays;
  daysAfterStart: number | null = 6;

  ngOnInit() { this.load(); }

  frequencyLabel(value: string) {
    return ({ Biweekly: 'Bi-weekly', HalfYearly: 'Half-yearly' } as Record<string, string>)[value] ?? value;
  }

  load() {
    this.error.set('');
    this.api.cycleRuleNames().pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: rules => this.directory.set(rules),
      error: error => this.error.set(apiError(error))
    });
  }

  selectFrequency(frequency: string) {
    this.frequency.set(frequency);
    this.selectRule('');
  }

  selectRule(id: string) {
    this.ruleId.set(id);
    this.startWeekday = this.selectedRule()?.startWeekday ?? null;
    this.daysAfterStart = this.selectedRule()?.daysAfterStart ?? 6;
    this.message.set('');
    this.error.set('');
    this.clearPreview();
  }

  addName() {
    if (!this.name.trim() || !this.frequency() || this.saving()) return;
    this.saving.set(true);
    this.error.set('');
    this.message.set('');
    this.api.createCycleRuleName(this.frequency(), this.name.trim()).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: rule => {
        this.directory.update(rules => [...(rules ?? []), rule]);
        this.name = '';
        this.saving.set(false);
        this.message.set('Rule name saved. Configure it under Custom rules.');
      },
      error: error => this.failed(error)
    });
  }

  canConfigure() {
    if (this.saving() || !this.ruleId() || this.selectedRule()?.calculation) return false;
    return this.frequency() !== 'Weekly' || (this.startWeekday !== null && this.daysAfterStart !== null &&
      Number.isInteger(this.daysAfterStart) && this.daysAfterStart >= 0 && this.daysAfterStart <= 365);
  }

  configure() {
    if (!this.canConfigure()) return;
    const id = this.ruleId();
    this.saving.set(true);
    this.error.set('');
    this.message.set('');
    const weekly = this.frequency() === 'Weekly';
    this.api.configureCycleRuleName(id, weekly ? this.startWeekday : null, weekly ? this.daysAfterStart : null).pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
      next: rule => {
        this.directory.update(rules => (rules ?? []).map(item => item.id === id ? rule : item));
        this.saving.set(false);
        this.message.set('Rule saved.');
      },
      error: error => this.failed(error)
    });
  }

  changeEffectiveFrom(value: string) {
    this.effectiveFrom.set(value);
    this.previewMonth(this.month());
  }

  changeMonthCount(count: number) {
    this.monthCount.set(count);
    this.previewMonth(this.month());
  }

  clearPreview() {
    this.previewRequest?.unsubscribe();
    this.periods.set([]);
    this.previewLoaded.set(false);
    this.previewLoading.set(false);
    this.previewError.set('');
  }

  previewMonth(month: string) {
    this.clearPreview();
    this.month.set(month);
    const rule = this.selectedRule();
    const from = this.effectiveFrom();
    if (!rule?.id || !month || !from) return;
    const draft = !rule.calculation && this.frequency() === 'Weekly' && this.canConfigure()
      && this.startWeekday !== null && this.daysAfterStart !== null
      ? { startWeekday: this.startWeekday, daysAfterStart: this.daysAfterStart } : undefined;
    if (rule.calculation !== 'WeekdayBased' && !draft) return;
    this.previewLoading.set(true);
    this.previewRequest = this.api.previewCycleRule(rule.id, month + '-01', from, this.monthCount(), draft)
      .pipe(takeUntilDestroyed(this.destroyRef)).subscribe({
        next: periods => {
          this.periods.set(periods);
          this.previewLoaded.set(true);
          this.previewLoading.set(false);
        },
        error: error => {
          this.previewError.set(apiError(error));
          this.previewLoading.set(false);
        }
      });
  }

  private failed(error: unknown) {
    this.saving.set(false);
    this.error.set(apiError(error));
  }
}
