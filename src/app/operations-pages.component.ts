import { CommonModule } from '@angular/common';
import { Component, OnChanges, computed, inject, input, signal } from '@angular/core';
import { FormsModule, NgForm } from '@angular/forms';
import { forkJoin } from 'rxjs';
import { Obligation, CalendarItem, ExtensionItem, ManagementAnalytics, NotificationItem, ReminderPolicy, ReportDefinition } from './dashboard.models';
import { DashboardService, SessionService, apiError } from './dashboard.service';

import { ExtensionRequestComponent } from './extension-request.component';

@Component({
  selector: 'app-operations-pages',
  imports: [CommonModule, FormsModule, ExtensionRequestComponent],
  styles: [`
    .extension-entry { max-width:840px; }
    .extension-entry>p { color:var(--muted); line-height:1.6; }
    .page-actions { display:flex; justify-content:flex-end; flex-wrap:wrap; gap:8px; margin-bottom:12px; }
  `],
  template: `
    @if (error()) { <div class="error-banner" role="alert">{{ error() }} <button type="button" (click)="load()">Retry</button></div> }
    @if (message()) { <div class="success-banner" role="status">{{ message() }}</div> }
    @if (loading()) { <p class="loading-inline" role="status">Loading operational data…</p> }

    @if (page() === 'Deadline Extensions') {
      <div class="page-actions"><button class="secondary" type="button" (click)="load()">Refresh</button></div>
      @if (!loading() && (!sessionCoordinator() || extensionTasks().length)) {
        <section class="setup-card extension-entry"><h3>Request deadline extension</h3><p>Select a report task, enter the proposed deadline and explain the request.</p><app-extension-request [obligations]="extensionTasks()" [pendingIds]="pendingExtensionIds()" (submitted)="extensionSubmitted()" /></section>
      }
      <section class="tracker-panel"><div class="panel-heading"><div><h3>Extension register</h3><span>{{ extensions().length }} requests</span></div></div><div class="table-wrap"><table><thead><tr><th>Report / obligation</th><th>Period</th><th>Current deadline</th><th>Requested deadline</th><th>Request</th><th>Status</th><th>Decision</th></tr></thead><tbody>
        @for (item of extensions(); track item.id) { <tr><td><strong>{{ item.report }}</strong><span>{{ item.obligation }}</span></td><td>{{ item.period }}</td><td>{{ item.originalDueAtUtc | date:'dd MMM y, HH:mm':'+0600' }}</td><td><strong>{{ item.requestedDueAtUtc | date:'dd MMM y, HH:mm':'+0600' }}</strong></td><td><span>{{ item.requestedBy }}</span><small>{{ item.reason }}</small>@if(item.permissionReference){<small>Ref: {{item.permissionReference}}</small>}</td><td><span class="status" [class]="item.status.toLowerCase()">{{ item.status }}</span></td><td>@if(item.status === 'Pending' && canManage()){<div class="decision-actions"><input #reason placeholder="Decision reason" aria-label="Decision reason"><button class="link-button" (click)="decide(item,'Approved',reason.value)">Approve</button><button class="link-button danger-text" (click)="decide(item,'Rejected',reason.value)">Reject</button></div>}@else{<span>{{ item.decisionReason || '—' }}</span>}</td></tr> }
        @empty { <tr><td colspan="7" class="empty">No extension requests.</td></tr> }
      </tbody></table></div></section>
    }

    @if (page() === 'Reminder Settings') {
      @if (canAdmin()) {
        <div class="page-actions">
          <button class="secondary" type="button" (click)="runAutomation('plan')">Plan now</button>
          <button class="primary" type="button" (click)="runAutomation('dispatch')">Dispatch due</button>
        </div>
      }
      <section class="operations-grid">
        <article class="setup-card"><h3>New reminder policy</h3><form #policyForm="ngForm" (ngSubmit)="savePolicy(policyForm)"><label>Policy name<input name="name" [(ngModel)]="policy.name" required maxlength="150"></label><label>Report<select name="report" [(ngModel)]="policy.reportDefinitionId"><option [ngValue]="null">All reports (administrator)</option>@for(r of reports();track r.id){<option [value]="r.id">{{r.name}}</option>}</select></label><div class="form-grid"><label>Obligation type<select name="category" [(ngModel)]="policy.obligationCategory"><option>All</option><option>Component</option><option>Main report</option></select></label><label>Lead days<input name="leadDays" [(ngModel)]="policy.leadDaysCsv" required placeholder="7,3,1,0"></label><label>Dispatch time<input type="time" name="dispatch" [(ngModel)]="policy.dispatchTime" required></label><label>Channels<input name="channels" [(ngModel)]="policy.channelsCsv" required placeholder="Email,SMS"></label><label>Recipients<input name="recipients" [(ngModel)]="policy.recipientsCsv" required placeholder="Primary,Alternate"></label><label>Escalate after days<input type="number" min="0" max="365" name="escalation" [(ngModel)]="policy.escalationAfterDays"></label></div><label class="checkbox"><input type="checkbox" name="overdue" [(ngModel)]="policy.dailyOverdueReminders">Send daily overdue reminders</label><label class="checkbox"><input type="checkbox" name="active" [(ngModel)]="policy.isActive">Policy active</label><button class="primary" [disabled]="busy()||policyForm.invalid">Save policy</button></form></article>
        <article class="tracker-panel"><div class="panel-heading"><div><h3>Active policies</h3><span>{{ policies().length }} configured</span></div></div><div class="policy-list">@for(item of policies();track item.id){<div><strong>{{item.name}}</strong><span>{{item.report}} · {{item.obligationCategory}}</span><small>{{item.leadDaysCsv}} days · {{item.dispatchTime}} · {{item.channelsCsv}}</small><span class="status" [class.sent]="item.isActive">{{item.isActive?'Active':'Inactive'}}</span></div>}@empty{<p class="empty">No reminder policies configured.</p>}</div></article>
      </section>
      <section class="tracker-panel"><div class="panel-heading"><div><h3>Delivery monitoring</h3><span>Latest provider attempts</span></div><button class="secondary" (click)="load()">Refresh</button></div><div class="table-wrap"><table><thead><tr><th>Report</th><th>Recipient</th><th>Channel</th><th>Scheduled</th><th>Status</th><th>Attempts</th><th>Provider result</th></tr></thead><tbody>@for(item of deliveries();track item.jobId){<tr><td><strong>{{item.report}}</strong><span>{{item.obligation}}</span></td><td>{{item.recipient}}</td><td>{{item.channel}}</td><td>{{item.dueAtUtc|date:'dd MMM y, HH:mm':'+0600'}}</td><td><span class="status" [class]="item.status.toLowerCase()">{{item.status}}</span></td><td>{{item.attemptCount}}</td><td>{{item.providerReference||item.failureReason||'Awaiting dispatch'}} @if(item.status==='Failed'&&canAdmin()){<button class="link-button" (click)="retry(item)">Retry</button>}</td></tr>}@empty{<tr><td colspan="7" class="empty">No notification jobs yet.</td></tr>}</tbody></table></div></section>
    }

    @if (page() === 'Reporting Calendar') {
      <div class="page-actions calendar-controls">
        <input type="month" aria-label="Reporting month" [(ngModel)]="month" (change)="loadCalendar()">
        <button class="secondary" type="button" (click)="loadCalendar()">Refresh</button>
      </div>
      @if(analytics();as stats){<section class="metrics compact"><div><b>Total obligations</b><strong>{{stats.total}}</strong></div><div><b>On-time rate</b><strong>{{stats.onTimeRate}}%</strong></div><div><b>At risk</b><strong>{{stats.reportsAtRisk}}</strong></div><div><b>Failed notifications</b><strong>{{stats.failedNotifications}}</strong></div></section>}
      <section class="calendar-layout"><article class="tracker-panel"><div class="panel-heading"><div><h3>{{monthLabel()}}</h3><span>{{calendar().length}} deadlines</span></div></div><div class="calendar-list">@for(item of calendar();track item.obligationId){<div class="calendar-row"><time><strong>{{item.dueAtUtc|date:'dd':'+0600'}}</strong><span>{{item.dueAtUtc|date:'MMM':'+0600'}}</span></time><div><strong>{{item.report}}</strong><span>{{item.obligation}} · {{item.period}}</span><small>{{item.owner}} · {{item.dueAtUtc|date:'HH:mm':'+0600'}}@if(item.hasApprovedExtension){ · Extended}</small></div><span class="status" [class]="statusClass(item.timeliness)">{{item.timeliness}}</span></div>}@empty{<p class="empty">No deadlines in this month.</p>}</div></article>
      @if(analytics();as stats){<article class="tracker-panel"><div class="panel-heading"><div><h3>Division performance</h3><span>Authorized records</span></div></div><div class="performance-list">@for(item of stats.divisions;track item.division){<div><strong>{{item.division}}</strong><span>{{item.sentOnTime}} on time · {{item.sentLate}} late · {{item.overdue}} overdue</span><div class="progress"><span [style.width.%]="item.total ? item.sentOnTime/item.total*100 : 0"></span></div></div>}@empty{<p class="empty">No performance data.</p>}</div></article>}</section>
    }
  `
})
export class OperationsPagesComponent implements OnChanges {
  readonly page = input.required<string>(); private readonly api=inject(DashboardService); private readonly session=inject(SessionService);
  protected readonly loading=signal(false); protected readonly busy=signal(false); protected readonly error=signal(''); protected readonly message=signal('');
  protected readonly extensions=signal<ExtensionItem[]>([]); protected readonly policies=signal<ReminderPolicy[]>([]); protected readonly deliveries=signal<NotificationItem[]>([]); protected readonly calendar=signal<CalendarItem[]>([]); protected readonly reports=signal<ReportDefinition[]>([]); protected readonly analytics=signal<ManagementAnalytics|null>(null);
  protected month=new Date().toISOString().slice(0,7); protected policy={name:'Standard regulatory reminder',reportDefinitionId:null as string|null,obligationCategory:'All',leadDaysCsv:'7,3,1,0',dispatchTime:'09:00',channelsCsv:'Email,SMS',recipientsCsv:'Primary,Alternate',dailyOverdueReminders:true,workingDaysCsv:'Sun,Mon,Tue,Wed,Thu',quietHoursStart:null,quietHoursEnd:null,escalationAfterDays:1,isActive:true};
  protected readonly extensionTasks = signal<Obligation[]>([]);
  protected readonly pendingExtensionIds = computed(() => this.extensions().filter(item => item.status === 'Pending').map(item => item.trackingObligationId));
  protected extensionSubmitted() { this.message.set('Extension request submitted. Awaiting approval.'); this.load(); }
  ngOnChanges(){this.load();}
  protected canManage(){return this.session.user()?.permissions.includes('extensions.review')??false;} protected canAdmin(){return this.session.user()?.permissions.includes('administration.manage')??false;}
  protected sessionCoordinator() { return this.session.user()?.permissions.includes('reports.coordinate') ?? false; }
  protected load(){this.loading.set(true);this.error.set('');const fail=(e:unknown)=>{this.loading.set(false);this.error.set(apiError(e));};const page=this.page();if(page==='Deadline Extensions'){forkJoin({extensions:this.api.extensions(),dashboard:this.api.getDashboard()}).subscribe({next:data=>{this.extensions.set(data.extensions);this.extensionTasks.set(data.dashboard.upcoming.filter(task=>task.canRecordSending));this.loading.set(false);},error:fail});return;}if(page==='Reminder Settings'){forkJoin({policies:this.api.reminderPolicies(),deliveries:this.api.notificationDeliveries(),reports:this.api.reports()}).subscribe({next:data=>{this.policies.set(data.policies);this.deliveries.set(data.deliveries);this.reports.set(data.reports);this.loading.set(false);},error:fail});return;}this.api.analytics().subscribe({next:data=>{this.analytics.set(data);this.loading.set(false);this.loadCalendar();},error:fail});}
  protected decide(item:ExtensionItem,decision:string,reason:string){if(!reason.trim()){this.error.set('Enter a decision reason.');return;}this.run(this.api.decideExtension(item.id,{decision,reason}),`Extension ${decision.toLowerCase()}.`);}
  protected savePolicy(form:NgForm){if(form.invalid)return;this.run(this.api.createReminderPolicy(this.policy),'Reminder policy saved.',()=>{form.resetForm({...this.policy,name:''});});}
  protected runAutomation(action:'plan'|'dispatch'){this.run(action==='plan'?this.api.planReminders():this.api.dispatchReminders(),action==='plan'?'Reminder jobs planned.':'Due reminders dispatched.');}
  protected retry(item:NotificationItem){this.run(this.api.retryNotification(item.jobId),'Notification queued for retry.');}
  protected loadCalendar(){const [year,month]=this.month.split('-').map(Number);const from=new Date(Date.UTC(year,month-1,1));const to=new Date(Date.UTC(year,month,1));this.api.calendar(from.toISOString(),to.toISOString()).subscribe({next:rows=>this.calendar.set(rows),error:e=>this.error.set(apiError(e))});}
  protected monthLabel(){const [year,month]=this.month.split('-').map(Number);return new Intl.DateTimeFormat('en-GB',{month:'long',year:'numeric',timeZone:'Asia/Dhaka'}).format(new Date(Date.UTC(year,month-1,1)));}
  protected statusClass(value:string){return value.toLowerCase().replaceAll(' ','-');}
  private run(request:any,message:string,after?:()=>void){this.busy.set(true);this.error.set('');request.subscribe({next:()=>{this.busy.set(false);this.message.set(message);after?.();this.load();},error:(e:unknown)=>{this.busy.set(false);this.error.set(apiError(e));}});}
}
