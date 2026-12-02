export interface AccessPermission { code:string; name:string; group:string; description:string; globalOnly:boolean }
export interface AccessRole { id:string; code:string; name:string; description:string|null; isActive:boolean; isSystem:boolean; permissions:string[]; rowVersion:string }
export interface AccessCatalog { roles:AccessRole[]; permissions:AccessPermission[] }
