import { ReportResponsibilityAssignmentsComponent } from './report-responsibilities.component';
import { HttpErrorResponse } from '@angular/common/http';
import { Component, ElementRef, Injector, OnInit, OnDestroy, afterNextRender, computed, inject, output, signal, viewChild, viewChildren } from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { forkJoin, Observable, Subscription } from 'rxjs';
import { DashboardService, SessionService, apiError } from './dashboard.service';
import { CycleRuleNameItem, Lookups, ManualCyclePeriod, ReportDefinition, ReportingCycle, SubmissionDestination, SubmissionRecipient, ReportConfigurationUpdate } from './dashboard.models';

import { SubmissionDestinationPickerComponent } from './submission-destination-picker.component';
import { ReportComponentEditorComponent } from './report-component-editor.component';
import { ReportProfileComponent } from './report-profile.component';

type SetupTab = 'reports' | 'create' | 'profile' | 'components' | 'cycles' | 'assignments';
type CycleEditorMode = 'list' | 'detail' | 'manual';
type ReportEditField = Exclude<keyof ReportConfigurationUpdate, 'rowVersion'>;
type CreateDivisionField = 'ownerDivisionId' | 'receivingDivisionId' | 'submittingDivisionId' | 'preparingDivisionId';

const regularRuleId = '00000000-0000-0000-0000-000000000000';

const reportFrequencyByCode = new Map([
  ['weekly', 'Weekly'],
  ['twice-monthly', 'Biweekly'],
  ['monthly', 'Monthly'],
  ['quarterly', 'Quarterly'],
  ['half-yearly', 'HalfYearly'],
  ['yearly', 'Yearly']
]);

@Component({
  selector: 'app-workspace-setup', imports: [FormsModule, ReportComponentEditorComponent, ReportProfileComponent, SubmissionDestinationPickerComponent, ReportResponsibilityAssignmentsComponent],
  styles: [`
    .cycle-details { display:grid; gap:14px; min-width:0; margin:0; padding:0; border:0; }
    .cycle-create-action { justify-self:end; }
    .cycle-notice { margin:0; color:var(--muted); }
    .cycle-list-head { display:flex; justify-content:space-between; align-items:flex-start; gap:16px; margin-bottom:14px; }
    .cycle-list-head h3 { margin:0 0 4px; }
    .cycle-list-head p { margin:0; color:var(--muted); }
    .cycle-list-actions { display:flex; align-items:end; gap:8px; flex-wrap:wrap; }
    .cycle-year { min-width:125px; }
    .setup-tab-panel.cycle-panel { max-height:none; overflow:visible; }
    .setup-tab-panel.assignment-panel { max-height:none; overflow:visible; }
    .cycle-table-wrap { overflow:visible; }
    .cycle-table { min-width:0; table-layout:fixed; }
    .cycle-table th,.cycle-table td { padding-inline:10px; }
    .cycle-table th:nth-child(1) { width:30%; }
    .cycle-table th:nth-child(2),.cycle-table th:nth-child(3) { width:21%; }
    .cycle-table th:nth-child(4) { width:10%; }
    .cycle-table th:nth-child(5) { width:18%; }
    .cycle-table td:last-child,.cycle-table th:last-child { text-align:right; }
    .cycle-editor-head { display:flex; align-items:center; gap:10px; grid-column:1/-1; }
    .cycle-editor-head h3 { margin:0; }
    .cycle-editor-head button { min-width:auto; padding:7px 10px; color:var(--muted); background:transparent; border:0; }
    .setup-editor .cycle-rule-summary { margin:0; color:#172d4b; font-size:15px; }
    .setup-editor .cycle-list-head .cycle-rule-summary { margin-bottom:4px; }
    .cycle-conflict { margin:0; }
    .setup-editor { padding:18px 22px 0; border:0; border-radius:0; box-shadow:none; }
    .setup-editor h3 { margin:0 0 14px; }
    .setup-editor>form { display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px 16px; align-items:start; }
    .setup-editor label { min-width:0; }
    @container report-form (max-width:880px) {
      .setup-editor > .report-inline-fields,.report-inline-fields .form-grid { grid-template-columns:minmax(0,1fr); }
    }
    .report-description,.setup-actions,.cycle-details,.cycle-notice,.cycle-state { grid-column:1/-1; }
    .setup-actions { position:sticky; bottom:0; z-index:1; display:flex; justify-content:flex-end; gap:10px; flex-wrap:wrap; padding:12px 0; border-top:1px solid var(--line); background:#fff; }
    .report-optional { padding:10px 12px; border:1px solid var(--line); border-radius:8px; }
    .report-optional summary { cursor:pointer; font-size:13px; font-weight:600; }
    .report-optional .form-grid { margin-top:12px; }
    .report-inline-fields .report-field [aria-invalid="true"] { border-color:#a22929; }
    .report-inline-fields .report-field .report-edit-notice {
      justify-self:start;
      margin-top:0;
      padding:4px 8px;
      border-inline-start:2px solid #c28a32;
      border-radius:4px;
      background:#fff7e6;
      color:#704912;
      font-weight:600;
      line-height:1.4;
    }
    @media(max-width:640px) { .setup-editor { padding:14px 12px 0; } .setup-editor>form { grid-template-columns:minmax(0,1fr); }.cycle-list-head { align-items:stretch; flex-direction:column; }.cycle-list-actions>* { flex:1; } }
  `],

  template: `
    @if (error()) { <div class="error-banner" role="alert">{{ error() }} <button type="button" (click)="load()">Retry</button></div> }
    @if (message()) { <div class="success-banner" role="status">{{ message() }}</div> }
    @if (loading()) { <p class="loading">Loading workspace setup…</p> }
    @else {
      <section class="report-workspace">
        <div class="report-tabbar report-toolbar">
          <div class="report-tabs" role="tablist" aria-label="Report configuration sections">
            @for (tab of tabs; track tab.id; let i=$index) {
              <button type="button" role="tab" [id]="'setup-tab-'+tab.id" [attr.aria-controls]="'setup-panel-'+tab.id"
                [attr.aria-selected]="activeTab()===tab.id" [attr.tabindex]="activeTab()===tab.id ? 0 : -1"
                (click)="selectTab(tab.id)" (keydown)="onTabKey($event,i)">{{ tab.label }}</button>
            }
          </div>
          @if (activeTab() !== 'create') {
            <div class="report-context">
              <label>
                <span class="sr-only">Selected report</span>
                <select name="workspaceReport" [ngModel]="selectedReportId()" (ngModelChange)="chooseReport($event)" [disabled]="workspaceBusy()">
                  <option value="">Choose report</option>
                  @for (r of reports(); track r.id) { <option [value]="r.id">{{ r.name }} - {{ r.code }}</option> }
                </select>
              </label>
              @if (selectedReport(); as selected) {
                <span class="report-context-meta">{{ selected.frequency }} · {{ selected.cycleCount }} {{ selected.cycleCount === 1 ? 'cycle' : 'cycles' }}</span>
              }
            </div>
          }
        </div>
        <section class="setup-tab-panel" [class.department-panel]="!!editDraft" role="tabpanel" id="setup-panel-reports"
          aria-labelledby="setup-tab-reports" [hidden]="activeTab()!=='reports'">
        @if (editDraft; as draft) {
          <article class="setup-card setup-editor report-inline-layout" aria-labelledby="edit-report-heading">
            <h3 #editHeading id="edit-report-heading" tabindex="-1">Edit report · {{ draft.report.code }}</h3>
            <form class="report-inline-fields" #editForm="ngForm" (ngSubmit)="updateReport(editForm)">
              <label class="report-field"><span>Code</span><input name="code" [value]="draft.report.code" disabled></label>
              <label class="report-field"><span>Report name</span><input name="name" [(ngModel)]="draft.values.name" [disabled]="busy()" required maxlength="150"></label>
              <label class="report-field"><span>Report type</span>
                <select name="reportTypeId" [(ngModel)]="draft.values.reportTypeId" [disabled]="busy()" required>
                  @for (type of lookups().reportTypes; track type.id) { <option [ngValue]="type.id">{{ type.name }}</option> }
                </select>
              </label>
              @for (field of editDivisionFields; track field.key) {
                @let fieldError = editFieldErrors()[field.key];
                @let locked = draft.report.divisionLocks?.[field.lock];
                <label class="report-field"><span>{{ field.label }}</span>
                  <select [name]="field.key" [ngModel]="draft.values[field.key]" [disabled]="busy() || !!locked"
                    (ngModelChange)="setEditDivision(field.key, $event)"
                    [attr.aria-invalid]="fieldError ? 'true' : null"
                    [attr.aria-describedby]="fieldError ? 'edit-error-' + field.key : locked ? 'edit-lock-' + field.key : null">
                    @if (!draft.report[field.key]) { <option [ngValue]="null" [disabled]="draft.report.useSameResponsibleDivision">Not configured</option> }
                    @else if (!hasDivision(draft.report[field.key]!)) {
                      <option [ngValue]="draft.report[field.key]" [disabled]="draft.report.useSameResponsibleDivision">Current division (inactive)</option>
                    }
                    @for (division of lookups().divisions; track division.id) {
                      <option [ngValue]="division.id" [disabled]="blocksSharedDivisionChange(draft.report, division.id)">{{ division.name }}</option>
                    }
                  </select>
                  @if (fieldError) {
                    <small [id]="'edit-error-' + field.key" class="report-edit-notice" role="alert">{{ fieldError }}</small>
                  } @else if (locked) {
                    <small [id]="'edit-lock-' + field.key" class="report-edit-notice">{{ field.label }} is locked because {{ field.responsibility }} is assigned in the current division.</small>
                  }
                </label>
              }
              <label class="report-field"><span>Reporting frequency</span>
                <select name="frequency" [(ngModel)]="draft.values.frequency" (ngModelChange)="resetEditCycleRule(draft.values)"
                  required [disabled]="draft.report.cycleCount > 0 || busy()"
                  [attr.aria-invalid]="editFieldErrors().frequency ? 'true' : null"
                  [attr.aria-describedby]="editFieldErrors().frequency ? 'edit-frequency-error' : draft.report.cycleCount > 0 ? 'edit-frequency-lock' : null">
                  @if (!hasFrequency(draft.report.frequency)) {
                    <option [value]="draft.report.frequency">{{ draft.report.frequency }}</option>
                  }
                  @for (frequency of frequencies(); track frequency.value) {
                    <option [value]="frequency.value">{{ frequency.name }}</option>
                  }
                </select>
                @if (draft.report.cycleCount > 0) {
                  <small id="edit-frequency-lock" class="report-edit-notice">Reporting frequency is locked because a reporting cycle exists.</small>
                }
                @if (editFieldErrors().frequency; as fieldError) {
                  <small id="edit-frequency-error" class="report-edit-notice" role="alert">{{ fieldError }}</small>
                }
              </label>
              @if (draft.values.frequency !== 'AdHoc') {
                <label class="report-field"><span>Cycle rule</span>
                  <select name="cycleRuleNameId" [(ngModel)]="draft.values.cycleRuleNameId"
                    (ngModelChange)="clearEditFieldError('cycleRuleNameId')" [disabled]="draft.report.cycleCount > 0 || busy()"
                    [attr.aria-describedby]="editFieldErrors().cycleRuleNameId || draft.report.cycleCount > 0 ? 'edit-cycle-rule-note' : null">
                    <option [ngValue]="null">Regular Rule</option>
                    @let customRules = availableCycleRules(draft.values.frequency);
                    @if (customRules.length) {
                      <optgroup label="Custom rules">
                        @for (rule of customRules; track rule.id) {
                          <option [ngValue]="rule.id">{{ rule.name }}</option>
                        }
                      </optgroup>
                    }
                  </select>
                  @if (editFieldErrors().cycleRuleNameId; as fieldError) {
                    <small id="edit-cycle-rule-note" class="report-edit-notice" role="alert">{{ fieldError }}</small>
                  } @else if (draft.report.cycleCount > 0) {
                    <small id="edit-cycle-rule-note" class="report-edit-notice">Cycle rule is locked because a reporting cycle exists.</small>
                  }
                </label>
              }
              <label class="report-field"><span>Report deadline after period end</span><input name="reportDeadlineOffsetDays" type="number" min="0" max="365" [(ngModel)]="draft.values.reportDeadlineOffsetDays" [disabled]="busy()" required><small>Calendar days</small></label>
              <label class="report-field"><span>Report submission time</span><input name="dueTime" type="time" step="any" [(ngModel)]="draft.values.dueTime" [disabled]="busy()" required><small>Asia/Dhaka</small></label>
              <label class="report-field"><span>Component deadline before report deadline</span><input name="componentDeadlineOffsetDays" type="number" min="0" max="365" [(ngModel)]="draft.values.componentDeadlineOffsetDays" [disabled]="busy()" required><small>Default calendar-day lead</small></label>
              <app-submission-destination-picker class="report-description" [recipients]="submissionRecipients()" [destination]="draft.values"
                [disabled]="busy()" (destinationChange)="updateEditDestination($event)" />
              <details class="report-optional report-description" open>
                <summary>Optional fields</summary>
                <div class="form-grid">
                  <label class="report-field"><span>Instruction reference</span><input name="instructionReference" [(ngModel)]="draft.values.instructionReference" [disabled]="busy()" maxlength="250"></label>
                  <label class="report-description report-field"><span>Description</span><textarea name="description" [(ngModel)]="draft.values.description" [disabled]="busy()" maxlength="1000" rows="2"></textarea></label>
                </div>
              </details>
              @if (editError()) { <div class="error-banner report-description" role="alert">{{ editError() }}</div> }
              <div class="setup-actions">
                <button class="secondary" type="button" [disabled]="busy()" (click)="closeReportEditor()">Cancel</button>
                <button class="primary" type="submit" [disabled]="busy() || editForm.invalid || !canSaveReport()">{{ busy() ? 'Saving…' : 'Save changes' }}</button>
              </div>
            </form>
          </article>
        } @else {
          <section class="tracker-panel reports-grid" aria-label="Reports"><div class="panel-heading"><h3>Reports ({{ reports().length }})</h3></div>
            <div class="table-wrap"><table><thead><tr><th scope="col">Report</th><th>Type</th><th>Frequency</th><th>Coordinating division</th><th>Submission recipient</th><th>Cycles</th><th>Actions</th></tr></thead><tbody>
              @for (r of directoryReports(); track r.id) {
                <tr [class.current-report]="r.id===selectedReportId()">
                  <td><strong>{{ r.name }}</strong><span>{{ r.code }}</span></td><td>{{ r.reportTypeName }}</td><td>{{ r.frequency }}</td><td>{{ divisionName(r.ownerDivisionId) }}</td>
                  <td><strong>{{ recipientName(r) }}</strong><span>{{ r.submissionDepartmentIds?.length ?? 0 }} {{ r.submissionDepartmentIds?.length===1 ? 'department' : 'departments' }}</span></td><td>{{ r.cycleCount }}</td>
                  <td><div class="report-row-actions">
                    @if (r.canEdit) {
                      <button #editAction class="link-button" type="button" (click)="editReport(r)" [attr.data-report-id]="r.id"
                        [attr.aria-label]="'Edit report '+r.code" [disabled]="workspaceBusy()">Edit</button>
                    }
                    <button class="link-button" type="button" (click)="openReportTab(r.id,'profile')" [attr.aria-label]="'Report profile for '+r.code" [disabled]="workspaceBusy()">Profile</button>
                    <button class="link-button" type="button" (click)="openReportTab(r.id,'components')" [attr.aria-label]="'Components for '+r.code" [disabled]="workspaceBusy()||!canOpen('components')">Components</button>
                    <button class="link-button" type="button" (click)="openReportTab(r.id,'cycles')" [attr.aria-label]="'Reporting cycles for '+r.code" [disabled]="workspaceBusy()||!canOpen('cycles')">Cycles</button>
                  </div></td>
                </tr>
              } @empty { <tr><td colspan="7" class="empty">No reports configured yet.</td></tr> }
            </tbody></table></div>
          </section>
        }
        </section>
        <section class="setup-tab-panel department-panel" role="tabpanel" id="setup-panel-create" aria-labelledby="setup-tab-create" [hidden]="activeTab()!=='create'">
            <article class="setup-card setup-editor report-inline-layout create-report-form"><h3>Create report</h3>
<form class="report-inline-fields" #reportForm="ngForm" (ngSubmit)="addReport(reportForm)">
          <label class="report-field"><span>Code</span><input name="code" [(ngModel)]="report.code" required maxlength="40"></label>
          <label class="report-field"><span>Report name</span><input name="name" [(ngModel)]="report.name" required maxlength="150"></label>
          <label class="report-field"><span>Report type</span><select name="reportTypeId" [(ngModel)]="report.reportTypeId" required><option [ngValue]="null">Choose report type</option>@for (type of lookups().reportTypes; track type.id) { <option [ngValue]="type.id">{{ type.name }}</option> }</select></label>
          <label class="report-field"><span>Components</span>
            <select name="singleComponent" [(ngModel)]="report.singleComponent">
              <option [ngValue]="true">Single</option>
              <option [ngValue]="false">Multiple</option>
            </select>
          </label>
          <label class="report-field"><span>Responsible divisions</span>
            <select name="useSameResponsibleDivision" [ngModel]="report.useSameResponsibleDivision" (ngModelChange)="setResponsibleDivisionMode($event)">
              <option [ngValue]="true">Same division</option>
              <option [ngValue]="false">Different divisions</option>
            </select>
          </label>
          @for (field of createDivisionFields; track field.key) {
            @if (field.key !== 'preparingDivisionId' || report.singleComponent) {
              <label class="report-field"><span>{{ field.label }}</span>
                <select [name]="field.key" [ngModel]="report[field.key]" (ngModelChange)="setCreateDivision(field.key, $event)" required>
                  <option value="">Choose division</option>
                  @for (division of lookups().divisions; track division.id) { <option [value]="division.id">{{ division.name }}</option> }
                </select>
              </label>
            }
          }
          <label class="report-field"><span>Reporting frequency</span>
            <select name="frequency" [(ngModel)]="report.frequency" (ngModelChange)="report.cycleRuleNameId = null" required [disabled]="!frequencies().length">
              <option value="">Choose a frequency</option>
              @for (frequency of frequencies(); track frequency.value) {
                <option [value]="frequency.value">{{ frequency.name }}</option>
              }
            </select>
          </label>
          <label class="report-field"><span>Cycle rule</span>
            <select name="cycleRuleNameId" [(ngModel)]="report.cycleRuleNameId" [disabled]="!report.frequency || busy()">
              <option [ngValue]="null">Regular Rule</option>
              @let customRules = availableCycleRules(report.frequency);
              @if (customRules.length) {
                <optgroup label="Custom rules">
                  @for (rule of customRules; track rule.id) {
                    <option [ngValue]="rule.id">{{ rule.name }}</option>
                  }
                </optgroup>
              }
            </select>
          </label>
          <label class="report-field"><span>Report deadline after period end</span><input name="reportDeadlineOffsetDays" type="number" min="0" max="365" [(ngModel)]="report.reportDeadlineOffsetDays" required><small>Calendar days</small></label>
          <label class="report-field"><span>Report submission time</span><input name="dueTime" type="time" [(ngModel)]="report.dueTime" required><small>Asia/Dhaka</small></label>
          <label class="report-field"><span>Component deadline before report deadline</span><input name="componentDeadlineOffsetDays" type="number" min="0" max="365" [(ngModel)]="report.componentDeadlineOffsetDays" required><small>Default calendar-day lead</small></label>
          <app-submission-destination-picker class="report-description" [recipients]="submissionRecipients()" [destination]="report"
            [disabled]="busy()" (destinationChange)="updateReportDestination($event)" />
          <details class="report-optional report-description"><summary>Optional fields</summary>
            <div class="form-grid">
          <label class="report-field"><span>Instruction reference</span><input name="instructionReference" [(ngModel)]="report.instructionReference" maxlength="250"></label>
          <label class="report-description report-field"><span>Description</span><textarea name="description" [(ngModel)]="report.description" maxlength="1000" rows="2"></textarea></label>
            </div>
          </details>
          @if (error()) { <div class="error-banner report-description" role="alert">{{ error() }}</div> }
          <div class="setup-actions"><button class="secondary" type="button" [disabled]="busy()" (click)="selectTab('reports')">Cancel</button><button class="primary" type="submit" [disabled]="busy() || reportForm.invalid || !hasFrequency(report.frequency) || !validDestination(report)">{{ busy() ? 'Saving…' : 'Create report' }}</button></div>
        </form>
            </article>
        </section>
        <section class="profile-panel" role="tabpanel" id="setup-panel-profile" aria-labelledby="setup-tab-profile" [hidden]="activeTab()!=='profile'">
          @if (activeTab() === 'profile') {
            @if (selectedReport(); as selected) {
              <app-report-profile [report]="selected" [lookups]="lookups()" [recipients]="submissionRecipients()" />
            } @else { <p class="setup-empty">Choose a report to view its profile.</p> }
          }
        </section>
        <section class="setup-tab-panel" role="tabpanel" id="setup-panel-components" aria-labelledby="setup-tab-components" [hidden]="activeTab()!=='components'">
          @if (selectedReport(); as selected) {
            @if (componentsOpened()) {
              <app-report-component-editor [lookups]="lookups()" [reports]="reports()" [initialReportId]="selected.id" [embedded]="true" />
            }
          } @else { <p class="setup-empty">Choose a report to view or add components.</p> }
        </section>
        <section class="setup-tab-panel cycle-panel" role="tabpanel" id="setup-panel-cycles" aria-labelledby="setup-tab-cycles" [hidden]="activeTab()!=='cycles'">
          @if (selectedReport(); as selected) {
              <article class="setup-card setup-editor report-inline-layout">
                @if (cycleEditorMode() === 'list') {
                  <div class="cycle-list-head">
                    <div>
                      <h3>Reporting cycles</h3>
                      <p class="cycle-rule-summary"><strong>{{ cycleScheduleLabel() }}</strong></p>
                      <p>Create the first cycle manually. After final submission, generate the next scheduled period or create it manually.</p>
                    </div>
                    <div class="cycle-list-actions">
                    @if (cycleYears().length > 1) { <label class="report-field cycle-year"><span>Year</span><select [ngModel]="cycleYear()" (ngModelChange)="cycleYear.set($event)"><option value="">All years</option>@for (year of cycleYears(); track year) { <option [value]="year">{{ year }}</option> }</select></label> }
                    @if (canGenerateCycles()) {
                      <button class="secondary" type="button" (click)="openManualCycle()" [disabled]="cycleCreationBlocked()">Create manually</button>
                      <button class="primary" type="button" (click)="generateCycle()" [disabled]="cycleCreationBlocked()">Generate cycle</button>
                    }
                  </div></div>
                  @if (cyclesLoading()) { <p class="cycle-state" role="status">Loading saved reporting cycles…</p> }
                  @if (cycleLoadError()) { <div class="error-banner cycle-state" role="alert">{{ cycleLoadError() }} <button type="button" (click)="selectReport(cycle.reportId)">Retry loading cycles</button></div> }
                  @if (cycleGenerationError()) { <p class="error-banner cycle-state" role="alert">{{ cycleGenerationError() }}</p> }
                  @if (openCycle(); as pending) {
                    <p class="cycle-state">
                      Complete final submission for <strong>{{ pending.periodLabel }}</strong> before opening another cycle.
                      <button class="link-button" type="button" (click)="selectReport(selected.id)">Refresh cycles</button>
                    </p>
                  }
                  @if (!cyclesLoading() && !cycleLoadError()) {
                    <div class="table-wrap cycle-table-wrap"><table class="cycle-table"><thead><tr><th>Period</th><th>Period start</th><th>Period end</th><th>Rule name</th><th>Tasks</th><th>Action</th></tr></thead><tbody>
                      @for (saved of filteredCycles(); track saved.id) { <tr><td><strong>{{ saved.periodLabel }}</strong><span>{{ saved.periodKey }}</span></td><td>{{ saved.periodStart }}</td><td>{{ saved.periodEnd }}</td><td>{{ saved.cycleRuleName ?? 'Regular Rule' }}</td><td>{{ saved.obligations.length }}</td><td><button class="link-button" type="button" (click)="openCycleDetail(saved.id)">View</button></td></tr> }
                      @empty { <tr><td colspan="6" class="empty">No reporting cycles found for this selection.</td></tr> }
                    </tbody></table></div>
                  }
                } @else {
                  <form class="report-inline-fields" #cycleForm="ngForm" (ngSubmit)="addCycle(cycleForm)">
                    <div class="cycle-editor-head"><button type="button" (click)="closeCycleEditor()" aria-label="Back to reporting cycles">←</button><h3>{{ cycleEditorMode() === 'manual' ? 'Create a manual cycle' : cycle.periodLabel }}</h3></div>
                    <fieldset class="cycle-details" [disabled]="cycleEditorMode()==='detail'">
                    @if (cycleEditorMode() === 'manual') {
                      <p class="cycle-rule-summary"><strong>{{ cycleScheduleLabel() }}</strong></p>
                    }
                    <div class="form-grid">
                      <label class="report-field"><span>Reporting year</span><input name="reportingYear" type="number" [ngModel]="cycle.reportingYear" (ngModelChange)="onReportingYearChange($event)" required min="2000" max="9998"></label>
                      @if (usesScheduledPicker()) {
                        <label class="report-field"><span>Reporting period</span>
                          <select name="reportingPeriod" [ngModel]="cycle.periodKey" (ngModelChange)="chooseManualPeriod($event)"
                            [disabled]="manualPeriodsLoading() || !manualPeriods().length" required>
                            <option value="">Choose a period</option>
                            @for (period of manualPeriods(); track period.periodKey) {
                              <option [value]="period.periodKey">{{ period.periodLabel }} ({{ period.periodStart }} to {{ period.periodEnd }})</option>
                            }
                          </select>
                        </label>
                      }
                      @if (!usesScheduledPicker() || selectedManualPeriod()) {
                        <label class="report-field"><span>Period key</span><input name="periodKey" [(ngModel)]="cycle.periodKey" [readOnly]="usesScheduledPicker()" required maxlength="80"></label>
                        <label class="report-field"><span>Period label</span><input name="periodLabel" [(ngModel)]="cycle.periodLabel" [readOnly]="usesScheduledPicker()" required maxlength="150"></label>
                        <label class="report-field"><span>Period start</span><input name="periodStart" type="date" [(ngModel)]="cycle.periodStart" [readOnly]="usesScheduledPicker()" [min]="cycleYearStart()" [max]="cycleYearEnd()" required></label>
                        <label class="report-field"><span>Period end</span><input name="periodEnd" type="date" [(ngModel)]="cycle.periodEnd" (ngModelChange)="onPeriodEndChange($event)" [readOnly]="usesScheduledPicker()" [min]="cycleYearStart()" [max]="usesScheduledPicker() || cycleEditorMode() === 'detail' ? null : cycleYearEnd()" required></label>
                      }
                    </div>
                    @if (usesScheduledPicker()) {
                      @if (manualPeriodsLoading()) { <p class="cycle-notice" role="status">Calculating eligible periods…</p> }
                      @else if (manualPeriodsError()) { <div class="error-banner" role="alert">{{ manualPeriodsError() }} <button type="button" (click)="loadManualPeriods(manualRequestedYear)">Retry</button></div> }
                      @else if (!manualPeriods().length && validManualYear()) { <p class="cycle-notice" role="status">No eligible periods are available in {{ cycle.reportingYear }}. Choose another reporting year.</p> }
                    }
                    @if (cycleEditorMode()==='manual') {
                      @if (manualCycleConflict(); as conflict) { <p class="error-banner cycle-conflict" role="alert">{{ conflict }}</p> }
                    }
                    @if (cycleEditorMode()==='manual' && cycleAssignmentsMissing()) { <p class="error-banner" role="alert">Check the task divisions, recipients, and any selected officers before creating this cycle.</p> }
                    @if (cycleEditorMode() === 'manual') {
                      <p class="cycle-deadline-note">Component tasks use the configured lead days before the final submission deadline.</p>
                    }
                    @if (!usesScheduledPicker() || selectedManualPeriod()) {
                      <div class="form-grid">
                        @for (task of tasks; track $index; let i = $index) {
                          <label class="report-field"><span>{{ task.type === 'BB' ? 'Final submission deadline (Asia/Dhaka)' : task.name + ' deadline (Asia/Dhaka)' }}</span><input type="datetime-local" [name]="'due'+i" [(ngModel)]="task.dueLocal" required></label>
                        }
                        @for (component of selectedManualPeriod()?.components ?? []; track $index) {
                          <label class="report-field"><span>{{ component.name }} deadline (Asia/Dhaka)</span><input type="datetime-local" [value]="manualComponentDeadline(component.deadlineLeadDays)" readonly></label>
                        }
                      </div>
                    }
                    @if (cycleEditorMode()==='detail' && !tasks.length) { <p class="cycle-notice">No tasks were saved for this cycle.</p> }
                    @if (cycleEditorMode()==='detail' && tasks.length && !hasSavedComponentTasks()) { <p class="cycle-notice">No component tasks were saved for this cycle.</p> }
                    @if (cycleEditorMode()==='manual') { <div class="setup-actions"><button class="secondary" type="button" (click)="closeCycleEditor()">Cancel</button><button class="primary" type="submit" [disabled]="busy() || cycleForm.invalid || cycleAssignmentsMissing() || !!manualCycleConflict() || (usesScheduledPicker() && !selectedManualPeriod())">Create cycle manually</button></div> }
                    </fieldset>
                  </form>
                }
              </article>
          } @else { <p class="setup-empty">Choose a report to view or create reporting cycles.</p> }
        </section>
        <section class="setup-tab-panel assignment-panel" role="tabpanel" id="setup-panel-assignments" aria-labelledby="setup-tab-assignments" [hidden]="activeTab()!=='assignments'">
          @if (activeTab()==='assignments') {
            @if (selectedReport(); as selected) { <app-report-responsibilities [reportId]="selected.id" (saving)="assignmentSaving.set($event)" (saved)="officerAssignmentsSaved()" /> }
            @else { <p class="setup-empty">Choose a report to assign officers.</p> }
          }
        </section>
      </section>
    }
  `
})
export class WorkspaceSetupComponent implements OnInit, OnDestroy {
  protected get tabs(): {id:SetupTab; label:string}[] { return ([
    {id:'reports',label:'Directory'}, {id:'create',label:'Create'}, {id:'cycles',label:'Cycles'}, {id:'assignments',label:'Responsibilities'},
    {id:'components',label:'Components'}, {id:'profile',label:'Profile'}
  ] as {id:SetupTab;label:string}[]).filter(t=>{
    const capability = ({create:'manageReports',cycles:'manageCycles',assignments:'manageResponsibilities',components:'manageComponents'} as Partial<Record<SetupTab,string>>)[t.id];
    return !capability || this.session.can(capability);
  }); }
  protected readonly activeTab = signal<SetupTab>('reports');
  protected readonly selectedReportId = signal('');
  protected readonly selectedReport = computed(() => this.reports().find(report => report.id === this.selectedReportId()));
  protected readonly canGenerateCycles = computed(() => this.session.can('manageCycles'));
  protected readonly componentsOpened = signal(false);
  private readonly componentEditor = viewChild(ReportComponentEditorComponent);
  readonly changed = output<void>();
  private readonly api = inject(DashboardService);
  private readonly session = inject(SessionService);
  private readonly injector = inject(Injector);
  private readonly editHeading = viewChild<ElementRef<HTMLElement>>('editHeading');
  private readonly editActions = viewChildren<ElementRef<HTMLButtonElement>>('editAction');
  protected readonly lookups = signal<Lookups>({ divisions: [], officers: [], reportTypes: [] });
  protected readonly submissionRecipients = signal<SubmissionRecipient[]>([]);
  protected readonly reports = signal<ReportDefinition[]>([]);
  protected readonly directoryReports = computed(() => [...this.reports()].sort((a, b) =>
    (Date.parse(b.createdAtUtc ?? '') || 0) - (Date.parse(a.createdAtUtc ?? '') || 0)));
  protected readonly loading = signal(true);
  protected readonly busy = signal(false);
  protected readonly assignmentSaving = signal(false);
  protected readonly error = signal('');
  protected readonly message = signal('');
  protected readonly frequencies = signal<{ value: string; name: string }[]>([]);
  protected readonly cycleRuleNames = signal<CycleRuleNameItem[]>([]);
  protected readonly manualPeriods = signal<ManualCyclePeriod[]>([]);
  protected readonly manualPeriodsLoading = signal(false);
  protected readonly manualPeriodsError = signal('');
  protected readonly selectedManualPeriod = signal<ManualCyclePeriod | null>(null);
  protected report = this.emptyReport();
  protected readonly createDivisionFields: ReadonlyArray<{ key: CreateDivisionField; label: string }> = [
    { key: 'ownerDivisionId', label: 'Coordinating division' },
    { key: 'receivingDivisionId', label: 'Receiving division' },
    { key: 'submittingDivisionId', label: 'Final submitting division' },
    { key: 'preparingDivisionId', label: 'Preparing division' }
  ];
  protected editDraft: { report: ReportDefinition; original: ReportConfigurationUpdate; values: ReportConfigurationUpdate } | null = null;
  protected readonly editError = signal('');
  protected readonly editFieldErrors = signal<Partial<Record<ReportEditField, string>>>({});
  protected readonly editDivisionFields = [
    { key: 'ownerDivisionId', label: 'Coordinating division', lock: 'coordinating', responsibility: 'Report Coordinator' },
    { key: 'receivingDivisionId', label: 'Receiving division', lock: 'receiving', responsibility: 'Report Receiver' },
    { key: 'submittingDivisionId', label: 'Final submitting division', lock: 'finalSubmitting', responsibility: 'Final Submission' }
  ] as const;
  protected cycle = { reportId: '', reportingYear: this.currentYear(), periodKey: '', periodLabel: '', periodStart: '', periodEnd: '' };
  protected tasks = [this.newTask()];
  protected readonly savedCycles = signal<ReportingCycle[]>([]);
  protected readonly cycleEditorMode = signal<CycleEditorMode>('list');
  protected readonly cycleYear = signal('');
  protected readonly cycleYears = computed(() => [...new Set(this.savedCycles().map(cycle => cycle.periodStart.slice(0, 4)))].sort((a, b) => b.localeCompare(a)));
  protected readonly filteredCycles = computed(() => this.savedCycles().filter(cycle => !this.cycleYear() || cycle.periodStart.startsWith(this.cycleYear())));
  protected readonly cyclesLoading = signal(false);
  protected readonly cycleLoadError = signal('');
  protected readonly cycleGenerationError = signal('');
  protected readonly openCycle = computed(() => this.savedCycles().find(cycle => cycle.isOpen));
  protected readonly cycleCreationBlocked = computed(() =>
    this.busy() || this.cyclesLoading() || !!this.cycleLoadError() || !!this.openCycle());
  protected savedCycleId = '';
  private cycleRequest?: Subscription;
  private manualPeriodsRequest?: Subscription;
  protected manualRequestedYear?: number;
  ngOnInit() { this.load(); }
  ngOnDestroy() { this.cycleRequest?.unsubscribe(); this.manualPeriodsRequest?.unsubscribe(); }
  protected officers(divisionId: string) { return this.lookups().officers.filter(u => u.divisionId === divisionId); }
  protected load(showLoading = true) {
    if (showLoading) this.loading.set(true);
    this.error.set('');
    forkJoin({ lookups: this.api.lookups(), reports: this.api.reports(), recipients: this.api.submissionRecipients(), frequencies: this.api.reportingFrequencies(), cycleRules: this.api.cycleRuleNames() }).subscribe({ next: data => {
      const frequencies = data.frequencies.flatMap(({ code, name }) => {
        const value = reportFrequencyByCode.get(code);
        return value ? [{ value, name }] : [];
      });
      if (!frequencies.some(item => item.value === 'Daily')) frequencies.unshift({ value: 'Daily', name: 'Daily' });
      this.frequencies.set(frequencies);
      this.cycleRuleNames.set(data.cycleRules);
      if (!this.hasFrequency(this.report.frequency)) {
        this.report.frequency = this.defaultFrequency();
        this.report.cycleRuleNameId = null;
      }
      this.lookups.set(data.lookups);
      this.reports.set(data.reports); this.submissionRecipients.set(data.recipients); this.loading.set(false);
      if (!data.reports.some(row => row.id === this.selectedReportId())) this.selectedReportId.set(data.reports[0]?.id ?? '');
      if (this.activeTab() === 'cycles' && this.cycle.reportId !== this.selectedReportId()) this.selectReport(this.selectedReportId());
    }, error: error => { this.loading.set(false); this.error.set(apiError(error)); } });
  }
  protected hasDivision(id: string) { return this.lookups().divisions.some(d => d.id === id); }
  protected hasOfficer(divisionId: string, id: string) { return this.officers(divisionId).some(u => u.id === id); }
  protected selectReport(reportId: string) {
    this.cycleRequest?.unsubscribe();
    this.clearManualPeriods();
    this.cycle = { reportId, reportingYear: this.currentYear(), periodKey: '', periodLabel: '', periodStart: '', periodEnd: '' };
    this.savedCycleId = ''; this.savedCycles.set([]); this.cycleLoadError.set(''); this.cycleGenerationError.set('');
    this.cycleEditorMode.set('list'); this.cycleYear.set('');
    this.resetCycleDraft(); this.cyclesLoading.set(!!reportId);
    if (!reportId) return;
    this.cycleRequest = this.api.cycles(reportId).subscribe({
      next: cycles => {
        this.savedCycles.set(cycles); this.cyclesLoading.set(false);
      },
      error: error => { this.cyclesLoading.set(false); this.cycleLoadError.set(apiError(error)); }
    });
  }
  protected selectCycle(id: string) {
    const saved = this.savedCycles().find(c => c.id === id);
    this.savedCycleId = saved?.id ?? '';
    if (!saved) { this.resetCycleDraft(); return; }
    this.cycle = { reportId: this.cycle.reportId, reportingYear: Number(saved.periodStart.slice(0, 4)), periodKey: saved.periodKey, periodLabel: saved.periodLabel, periodStart: saved.periodStart, periodEnd: saved.periodEnd };
    this.tasks = saved.obligations.map(task => ({ ...task, receivingDivisionId: task.receivingDivisionId ?? '', primaryAssigneeId: task.primaryAssigneeId ?? '', alternateAssigneeId: task.alternateAssigneeId ?? '',
      primaryAssigneeName: task.primaryAssigneeName ?? 'Unassigned', alternateAssigneeName: task.alternateAssigneeName ?? '',
      dueLocal: this.dhakaInputValue(task.dueAtUtc) }));
  }
  protected generateCycle() {
    const reportId = this.selectedReportId();
    if (!reportId || this.cycleCreationBlocked() || !this.canGenerateCycles()) return;
    this.cycleGenerationError.set('');
    if (!this.savedCycles().length) {
      this.message.set('');
      this.cycleGenerationError.set('Please create the first cycle manually.');
      return;
    }
    this.busy.set(true); this.error.set(''); this.message.set('');
    this.api.generateCycle(reportId).subscribe({
      next: result => {
        this.busy.set(false);
        this.message.set(result.created ? `Created reporting cycle ${result.periodLabel}.` : `Reporting cycle ${result.periodLabel} already exists.`);
        this.selectReport(reportId); this.changed.emit(); this.load(false);
      },
      error: error => { this.busy.set(false); this.cycleGenerationError.set(apiError(error)); }
    });
  }
  protected openManualCycle() {
    if (this.cycleCreationBlocked() || !this.canGenerateCycles()) return;
    this.cycleGenerationError.set('');
    this.selectCycle('');
    this.cycle.reportingYear = Number(this.cycleYear()) || this.currentYear();
    this.cycleEditorMode.set('manual');
    if (this.usesScheduledPicker()) this.loadManualPeriods();
  }
  protected openCycleDetail(id: string) { this.selectCycle(id); this.cycleEditorMode.set('detail'); }
  protected closeCycleEditor() {
    this.clearManualPeriods(); this.savedCycleId = ''; this.resetCycleDraft(); this.cycleEditorMode.set('list');
  }
  protected usesScheduledPicker() {
    const frequency = this.selectedReport()?.frequency;
    return this.cycleEditorMode() === 'manual' && !!frequency && frequency !== 'Daily' && frequency !== 'AdHoc';
  }
  protected cycleScheduleLabel() {
    const period = this.cycleEditorMode() === 'manual' ? this.selectedManualPeriod() : null;
    const report = this.selectedReport();
    const frequency = period?.frequency ?? report?.frequency ?? '';
    if (frequency === 'AdHoc') return 'Ad Hoc';
    const label = this.frequencies().find(item => item.value === frequency)?.name ?? frequency;
    if (frequency === 'Daily') return label;
    const rule = period?.cycleRuleName ?? this.cycleRuleNames().find(item => item.id === report?.cycleRuleNameId)?.name ?? 'Regular Rule';
    return `${label} · ${rule}`;
  }
  private clearManualPeriods() {
    this.manualPeriodsRequest?.unsubscribe();
    this.manualPeriodsLoading.set(false); this.manualPeriodsError.set('');
    this.manualPeriods.set([]); this.selectedManualPeriod.set(null);
  }
  protected loadManualPeriods(year?: number) {
    this.clearManualPeriods();
    this.manualRequestedYear = year;
    this.chooseManualPeriod('');
    if (!this.cycle.reportId || (year !== undefined && !this.validManualYear())) return;
    this.manualPeriodsLoading.set(true);
    this.manualPeriodsRequest = this.api.manualCyclePeriods(this.cycle.reportId, year).subscribe({
      next: result => {
        this.cycle.reportingYear = result.year;
        this.manualPeriods.set(result.periods);
        this.chooseManualPeriod(result.selectedPeriodKey ?? '');
        this.manualPeriodsLoading.set(false);
      },
      error: error => { this.manualPeriodsError.set(apiError(error)); this.manualPeriodsLoading.set(false); }
    });
  }
  protected chooseManualPeriod(key: string) {
    const period = this.manualPeriods().find(option => option.periodKey === key) ?? null;
    this.selectedManualPeriod.set(period);
    this.cycle.periodKey = period?.periodKey ?? '';
    this.cycle.periodLabel = period?.periodLabel ?? '';
    this.cycle.periodStart = period?.periodStart ?? '';
    this.cycle.periodEnd = period?.periodEnd ?? '';
    const final = this.tasks.find(task => task.type === 'BB');
    if (final) {
      final.dueLocal = period ? this.dhakaInputValue(period.finalDueAtUtc) : '';
      final.receiptRequired = period?.receiptRequired ?? false;
      final.evidenceRequired = !!period;
    }
  }
  protected manualComponentDeadline(days: number) {
    const due = this.tasks.find(task => task.type === 'BB')?.dueLocal;
    return due ? this.addCalendarDays(due.slice(0, 10), -days) + due.slice(10) : '';
  }
  private resetCycleDraft() {
    const report = this.reports().find(r => r.id === this.cycle.reportId);
    this.cycle = { ...this.cycle, periodKey: '', periodLabel: '', periodStart: '', periodEnd: '' };
    const task = this.newTask();
    if (report) {
      task.recipient = report.submissionDestination ?? report.bbRecipient; task.divisionId = report.submittingDivisionId ?? ''; task.primaryAssigneeId = report.primarySubmittingAssigneeId ?? ''; task.alternateAssigneeId = report.alternateSubmittingAssigneeId ?? '';
      if (!this.hasOfficer(task.divisionId, task.primaryAssigneeId)) {
        task.primaryAssigneeId = '';
        task.alternateAssigneeId = '';
      }
    }
    this.tasks = [task];
  }
  protected cycleYearStart() { return `${this.cycle.reportingYear}-01-01`; }
  protected cycleYearEnd() { return `${this.cycle.reportingYear}-12-31`; }
  protected validManualYear() {
    return Number.isInteger(this.cycle.reportingYear) && this.cycle.reportingYear >= 2000 && this.cycle.reportingYear <= 9998;
  }
  protected onReportingYearChange(value: number | string | null) {
    this.cycle.reportingYear = Number(value);
    if (this.usesScheduledPicker()) this.loadManualPeriods(this.cycle.reportingYear);
    else {
      if (this.cycle.periodStart && !this.cycle.periodStart.startsWith(`${this.cycle.reportingYear}-`)) this.cycle.periodStart = '';
      if (this.cycle.periodEnd && !this.cycle.periodEnd.startsWith(`${this.cycle.reportingYear}-`)) this.onPeriodEndChange('');
    }
  }
  protected onPeriodEndChange(value: string) {
    this.cycle.periodEnd = value;
    const finalTask = this.tasks.find(task => task.type === 'BB');
    if (!finalTask) return;
    if (!value) { finalTask.dueLocal = ''; return; }
    const report = this.selectedReport();
    const dueTime = report?.dueTime?.slice(0, 5) || '17:00';
    const deadlineDate = this.addCalendarDays(value, report?.reportDeadlineOffsetDays ?? 0);
    finalTask.dueLocal = `${deadlineDate}T${dueTime}`;
  }
  private addCalendarDays(value: string, days: number) {
    const date = new Date(`${value}T00:00:00Z`);
    date.setUTCDate(date.getUTCDate() + (Number(days) || 0));
    return date.toISOString().slice(0, 10);
  }
  protected manualCycleConflict() {
    if (this.cycleEditorMode() !== 'manual') return '';
    if (!this.validManualYear())
      return 'Choose a valid reporting year.';
    if ((this.cycle.periodStart && !this.cycle.periodStart.startsWith(`${this.cycle.reportingYear}-`)) ||
        (!this.usesScheduledPicker() && this.cycle.periodEnd && !this.cycle.periodEnd.startsWith(`${this.cycle.reportingYear}-`)))
      return 'Choose dates within the selected reporting year.';
    if (!this.cycle.periodStart || !this.cycle.periodEnd) return '';
    if (this.cycle.periodEnd < this.cycle.periodStart) return 'Period end cannot be earlier than period start.';
    const cycles = this.savedCycles();
    if (cycles.some(item => item.periodKey.toLowerCase() === this.cycle.periodKey.trim().toLowerCase()))
      return 'This period key already exists for the selected report.';
    if (cycles.some(item => item.periodStart === this.cycle.periodStart)) return 'A cycle already starts on this date.';
    if (cycles.some(item => item.periodEnd === this.cycle.periodEnd)) return 'A cycle already ends on this date.';
    const overlap = cycles.find(item => this.cycle.periodStart <= item.periodEnd && this.cycle.periodEnd >= item.periodStart);
    return overlap ? `This period overlaps ${overlap.periodLabel} (${overlap.periodStart} to ${overlap.periodEnd}).` : '';
  }
  protected hasSavedComponentTasks() {
    return this.tasks.some(task => task.type === 'Internal');
  }

  private dhakaInputValue(utc: string): string {
    // SQL Server can return UTC timestamps without a timezone suffix.
    const timestamp = Date.parse(/(?:Z|[+-]\d{2}:?\d{2})$/i.test(utc) ? utc : utc + 'Z');
    return Number.isFinite(timestamp) ? new Date(timestamp + 6 * 60 * 60 * 1000).toISOString().slice(0, 16) : '';
  }

  protected cycleAssignmentsMissing() {
    return this.tasks.some(task => !task.divisionId || !task.recipient.trim() ||
      (task.primaryAssigneeId && !this.hasOfficer(task.divisionId, task.primaryAssigneeId)) ||
      (task.alternateAssigneeId && !this.hasOfficer(task.divisionId, task.alternateAssigneeId)) ||
      (task.type === 'Internal' && task.receiptRequired && !task.receivingDivisionId));
  }
  protected divisionName(id: string | null) { return this.lookups().divisions.find(d => d.id === id)?.name ?? 'Not configured'; }
  protected workspaceBusy() { return this.assignmentSaving() || this.busy() || (this.componentEditor()?.isSaving() ?? false); }
  protected recipientName(report: ReportDefinition) {
    return this.submissionRecipients().find(item => item.id === report.submissionRecipientId)?.name ?? report.bbRecipient;
  }
  protected officerAssignmentsSaved() {
    this.changed.emit();
    this.api.reports().subscribe({ next: reports => this.reports.set(reports), error: error => this.error.set(apiError(error)) });
  }
  protected chooseReport(id: string) {
    if (this.workspaceBusy() || id === this.selectedReportId()) return;
    this.editDraft = null;
    this.selectedReportId.set(id);
    this.error.set('');
    if (this.activeTab() === 'cycles') this.selectReport(id);
  }
  protected openReportTab(id: string, tab: SetupTab) {
    if (this.workspaceBusy()) return;
    this.chooseReport(id);
    this.selectTab(tab);
  }
  protected canOpen(tab:SetupTab){return this.tabs.some(t=>t.id===tab);}
  protected selectTab(tab: SetupTab) {
    if (this.workspaceBusy() || !this.tabs.some(t=>t.id===tab)) return;
    this.editDraft = null;
    if (tab !== this.activeTab()) this.error.set('');
    if (tab === 'components') this.componentsOpened.set(true);
    if (tab === 'cycles' && this.cycle.reportId !== this.selectedReportId()) this.selectReport(this.selectedReportId());
    this.activeTab.set(tab);
  }
  protected onTabKey(event: KeyboardEvent, index: number) {
    const last = this.tabs.length - 1;
    const next = event.key === 'ArrowRight' ? (index + 1) % this.tabs.length
      : event.key === 'ArrowLeft' ? (index + last) % this.tabs.length
      : event.key === 'Home' ? 0 : event.key === 'End' ? last : null;
    if (next === null || this.workspaceBusy()) return;
    event.preventDefault();
    this.selectTab(this.tabs[next].id);
    (event.currentTarget as HTMLElement).parentElement?.querySelectorAll<HTMLButtonElement>('[role=tab]')[next]?.focus();
  }
  private emptyReport() {
    return {
      code: '', name: '', reportTypeId: 2 as number | null, singleComponent: true, useSameResponsibleDivision: true,
      ownerDivisionId: '', receivingDivisionId: '', submittingDivisionId: '', preparingDivisionId: '',
      submissionRecipientId: '', submissionDepartmentIds: [] as string[], frequency: this.defaultFrequency(),
      cycleRuleNameId: null as string | null, dueTime: '17:00', reportDeadlineOffsetDays: 0, componentDeadlineOffsetDays: 1,
      instructionReference: '', description: ''
    };
  }
  protected setCreateDivision(field: CreateDivisionField, divisionId: string) {
    if (this.report.useSameResponsibleDivision) {
      for (const { key } of this.createDivisionFields) this.report[key] = divisionId;
    } else {
      this.report[field] = divisionId;
    }
  }
  protected setResponsibleDivisionMode(sameDivision: boolean) {
    this.report.useSameResponsibleDivision = sameDivision;
    if (!sameDivision) return;
    const selected = new Set(this.createDivisionFields
      .filter(({ key }) => key !== 'preparingDivisionId' || this.report.singleComponent)
      .map(({ key }) => this.report[key])
      .filter(division => this.hasDivision(division)));
    const [division] = selected;
    this.setCreateDivision('ownerDivisionId', selected.size === 1 ? division : '');
  }
  private defaultFrequency() {
    return this.hasFrequency('Monthly') ? 'Monthly' : this.frequencies()[0]?.value ?? '';
  }

  private currentYear() { return Number(new Intl.DateTimeFormat('en', { year: 'numeric', timeZone: 'Asia/Dhaka' }).format(new Date())); }

  protected availableCycleRules(frequency: string) {
    return this.cycleRuleNames().filter(rule => rule.frequency === frequency && rule.id && rule.calculation);
  }

  protected resetEditCycleRule(values: ReportConfigurationUpdate) {
    values.cycleRuleNameId = null;
    this.clearEditFieldError('frequency');
    this.clearEditFieldError('cycleRuleNameId');
  }

  protected hasFrequency(value: string) {
    return this.frequencies().some(frequency => frequency.value === value);
  }

  protected validDestination(destination: SubmissionDestination) {
    const recipient = this.submissionRecipients().find(r => r.id === destination.submissionRecipientId);
    return !!recipient && destination.submissionDepartmentIds.length > 0
      && destination.submissionDepartmentIds.every(id => recipient.departments.some(department => department.id === id));
  }
  protected updateReportDestination(destination: SubmissionDestination) {
    this.report = {...this.report, ...destination};
  }
  protected addReport(form: NgForm) {
    if (form.invalid || !this.hasFrequency(this.report.frequency) || !this.validDestination(this.report) || this.busy()) return;
    const { singleComponent, preparingDivisionId, ...report } = this.report;
    const dueTime = report.dueTime.length === 5 ? report.dueTime + ':00' : report.dueTime;
    const components = singleComponent ? [{ name: report.name, providerDivisionId: preparingDivisionId }] : [];
    const message = singleComponent ? 'Report and component created.' : 'Report created.';
    this.save(this.api.createReport({ ...report, dueTime, components }), message, saved => {
      this.report = this.emptyReport();
      this.selectedReportId.set(saved.id);
      this.selectTab('reports');
    });
  }
  protected editReport(report: ReportDefinition) {
    if (!report.canEdit || this.workspaceBusy()) return;
    this.chooseReport(report.id);
    this.message.set('');
    this.editError.set('');
    this.editFieldErrors.set({});
    const original: ReportConfigurationUpdate = {
      name: report.name, reportTypeId: report.reportTypeId,
      frequency: report.frequency, cycleRuleNameId: report.cycleRuleNameId ?? null, ownerDivisionId: report.ownerDivisionId,
      receivingDivisionId: report.receivingDivisionId, submittingDivisionId: report.submittingDivisionId,
      dueTime: (report.dueTime ?? '17:00').replace(/^(\d\d:\d\d):00$/, '$1'),
      reportDeadlineOffsetDays: report.reportDeadlineOffsetDays ?? 0,
      componentDeadlineOffsetDays: report.componentDeadlineOffsetDays ?? 1,
      submissionRecipientId: report.submissionRecipientId ?? '',
      submissionDepartmentIds: [...(report.submissionDepartmentIds ?? [])].sort(),
      instructionReference: report.instructionReference ?? '', description: report.description ?? '',
      rowVersion: report.rowVersion
    };
    this.editDraft = { report, original, values: { ...original } };
    afterNextRender(() => this.editHeading()?.nativeElement.focus(), { injector: this.injector });
  }
  protected closeReportEditor() {
    const reportId = this.editDraft?.report.id;
    if (!reportId || this.busy()) return;
    this.editDraft = null;
    afterNextRender(() => {
      this.editActions().find(action => action.nativeElement.dataset['reportId'] === reportId)?.nativeElement.focus();
    }, { injector: this.injector });
  }
  protected clearEditFieldError(field: ReportEditField) {
    if (this.editFieldErrors()[field]) {
      this.editFieldErrors.update(errors => ({ ...errors, [field]: undefined }));
    }
  }
  protected blocksSharedDivisionChange(report: ReportDefinition, divisionId: string) {
    return !!report.useSameResponsibleDivision && this.editDivisionFields.some(({ key, lock }) =>
      report.divisionLocks?.[lock] && report[key] !== divisionId);
  }
  protected setEditDivision(field: (typeof this.editDivisionFields)[number]['key'], divisionId: string | null) {
    const draft = this.editDraft;
    if (!draft) return;
    if (!draft.report.useSameResponsibleDivision) {
      if (field === 'ownerDivisionId') draft.values.ownerDivisionId = divisionId ?? '';
      else draft.values[field] = divisionId;
      this.clearEditFieldError(field);
      return;
    }
    if (!divisionId || this.blocksSharedDivisionChange(draft.report, divisionId)) return;
    for (const { key } of this.editDivisionFields) {
      draft.values[key] = divisionId;
      this.clearEditFieldError(key);
    }
  }
  protected updateEditDestination(destination: SubmissionDestination) {
    const draft = this.editDraft;
    if (draft) {
      draft.values = { ...draft.values, ...destination, submissionDepartmentIds: [...destination.submissionDepartmentIds].sort() };
    }
  }
  protected canSaveReport() {
    const draft = this.editDraft;
    if (!draft) return false;
    const { values, original } = draft;
    const destinationChanged = values.submissionRecipientId !== original.submissionRecipientId ||
      values.submissionDepartmentIds.join(',') !== original.submissionDepartmentIds.join(',');
    return !!values.name.trim() &&
      Number.isInteger(values.reportDeadlineOffsetDays) && Number.isInteger(values.componentDeadlineOffsetDays) &&
      (!destinationChanged || this.validDestination(values)) && JSON.stringify(values) !== JSON.stringify(original);
  }
  protected updateReport(form: NgForm) {
    const draft = this.editDraft;
    if (!draft || form.invalid || this.workspaceBusy() || !this.canSaveReport()) return;
    this.busy.set(true);
    this.editError.set('');
    this.editFieldErrors.set({});
    this.api.updateReportConfiguration(draft.report.id, { ...draft.values,
      cycleRuleNameId: draft.values.cycleRuleNameId ?? regularRuleId }).subscribe({
      next: () => {
        this.busy.set(false);
        this.closeReportEditor();
        this.message.set('Report updated.');
        this.changed.emit();
        this.load(false);
      },
      error: (error: unknown) => {
        this.busy.set(false);
        const validation = error instanceof HttpErrorResponse ? error.error?.errors : undefined;
        if (validation && typeof validation === 'object') {
          const fields: ReportEditField[] = ['frequency', 'cycleRuleNameId', ...this.editDivisionFields.map(field => field.key)];
          const inline: Partial<Record<ReportEditField, string>> = {};
          for (const field of fields) {
            const messages = validation[field];
            if (Array.isArray(messages) && messages.every(message => typeof message === 'string')) {
              inline[field] = messages.join(' ');
            }
          }
          if (Object.keys(inline).length) {
            this.editFieldErrors.set(inline);
            this.editError.set(Object.entries(validation)
              .filter(([field]) => !fields.includes(field as ReportEditField))
              .flatMap(([, messages]) => Array.isArray(messages) ? messages : []).join(' '));
            return;
          }
        }
        this.editError.set(apiError(error));
        if (error instanceof HttpErrorResponse && error.status === 409) this.officerAssignmentsSaved();
      }
    });
  }
  protected addCycle(form: NgForm) {
    if (form.invalid || this.busy() || this.cycleAssignmentsMissing() || this.manualCycleConflict()) return;
    if (this.usesScheduledPicker() && !this.selectedManualPeriod()) return;
    if (this.savedCycleId || this.cyclesLoading() || this.cycleLoadError() || !this.cycle.reportId) return;
    const obligations = this.tasks.map(task => ({ ...task, receivingDivisionId: task.type === 'Internal' ? task.receivingDivisionId || null : null, primaryAssigneeId: task.primaryAssigneeId || null, alternateAssigneeId: task.alternateAssigneeId || null, dueAtUtc: new Date(task.dueLocal + '+06:00').toISOString() }));
    this.save(this.api.createCycle(this.cycle.reportId, { ...this.cycle, obligations }), 'Reporting cycle created. Obligations are now available in the trackers.', () => { this.selectReport(this.cycle.reportId); });
  }
  private newTask() { return { name: 'Final submission', type: 'BB', divisionId: this.session.user()?.divisionId ?? '', primaryAssigneeId: this.session.user()?.id ?? '', alternateAssigneeId: '', receivingDivisionId: '', divisionName: '', primaryAssigneeName: '', alternateAssigneeName: '', recipient: '', dueLocal: '', receiptRequired: false, evidenceRequired: false }; }
  private save<T>(request: Observable<T>, message: string, reset: (value:T) => void) {
    this.busy.set(true); this.error.set(''); this.message.set('');
    request.subscribe({ next: value => { this.busy.set(false); reset(value); this.message.set(message); this.changed.emit(); this.load(false); }, error: error => { this.busy.set(false); this.error.set(apiError(error)); } });
  }
}


