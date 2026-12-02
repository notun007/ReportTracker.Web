import { Component, OnChanges, inject, input, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { AccessCatalog, AccessRole } from './access.models';
import { SessionService, apiError } from './dashboard.service';

@Component({selector:'app-access-management',imports:[FormsModule],templateUrl:'./access-management.component.html',styleUrl:'./access-management.component.scss'})
export class AccessManagementComponent implements OnChanges {
  readonly mode=input<'roles'|'permissions'>('roles');
  private readonly http=inject(HttpClient); private readonly session=inject(SessionService);
  protected readonly catalog=signal<AccessCatalog|null>(null);
  protected readonly busy=signal(false); protected readonly error=signal(''); protected readonly message=signal('');
  protected readonly selected=signal<AccessRole|null>(null); protected readonly editing=signal(false);
  protected form={code:'',name:'',description:'',isActive:true,permissions:[] as string[]};
  protected canEdit(){return this.session.can('manageRoles');}
  ngOnChanges(){this.selected.set(null);this.editing.set(false);this.load();}
  protected load(){
    if (!this.session.can('readRoles')) { this.error.set('You do not have access to the permission catalogue.'); return; }
    this.busy.set(true);this.error.set('');this.http.get<AccessCatalog>('/api/access/catalog').subscribe({next:c=>{this.catalog.set(c);this.busy.set(false);},error:e=>this.fail(e)});
  }
  protected edit(role:AccessRole|null){this.selected.set(role);this.form=role?{code:role.code,name:role.name,description:role.description??'',isActive:role.isActive,permissions:[...role.permissions]}:{code:'',name:'',description:'',isActive:true,permissions:[]};this.editing.set(true);this.message.set('');}
  protected groups(){return [...new Set(this.catalog()?.permissions.map(p=>p.group)??[])];}
  protected permissions(group:string){return this.catalog()?.permissions.filter(p=>p.group===group)??[];}
  protected granting(code:string){return this.catalog()?.roles.filter(r=>r.isActive&&r.permissions.includes(code)).map(r=>r.name).join(', ')||'No active roles';}
  protected toggle(code:string,checked:boolean){this.form.permissions=checked?[...this.form.permissions,code]:this.form.permissions.filter(p=>p!==code);}
  protected saveRole(){if(this.busy())return;this.busy.set(true);this.error.set('');const role=this.selected();const request=role?this.http.put('/api/access/roles/'+role.id,{...this.form,rowVersion:role.rowVersion}):this.http.post('/api/access/roles',{code:this.form.code,name:this.form.name,description:this.form.description,permissions:this.form.permissions});request.subscribe({next:()=>{this.editing.set(false);this.success('Role saved.');this.load();this.session.load().subscribe({error:()=>{}});},error:e=>this.fail(e)});}
  private success(text:string){this.message.set(text);setTimeout(()=>this.message.set(''),4500);}
  private fail(e:unknown){this.busy.set(false);this.error.set(apiError(e));}
}
