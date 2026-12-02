export interface SidebarItem { title: string; label: string; icon: string }
export interface SidebarGroup { id: string; title: string; icon: string; tone: string; items: SidebarItem[] }
export interface SidebarState { expandedGroup: string | null; activeView: string }

export const administrationDestinations: Readonly<Record<string, 'users'|'access'|'roles'|'divisions'|'recipients'|'departments'|'frequencies'|'schedules'>> = {
  'Users':'users', 'Role Assignments':'access', 'Roles':'roles', 'Divisions':'divisions',
  'Submission Recipients':'recipients', 'Recipient Departments':'departments',
  'Reporting Frequencies':'frequencies', 'Reporting Cycle Rules':'schedules'
};

export function sidebarStorageKey(userId: string): string { return 'reporttracker.sidebar.' + userId; }
export function readSidebarState(userId: string): SidebarState | null {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(sidebarStorageKey(userId)) ?? 'null');
    if (!saved || typeof saved !== 'object') return null;
    const state = saved as Partial<SidebarState>;
    if ((state.expandedGroup !== null && typeof state.expandedGroup !== 'string') || typeof state.activeView !== 'string') return null;
    return {expandedGroup:state.expandedGroup,activeView:state.activeView === 'User Access' ? 'Role Assignments' : state.activeView};
  } catch { return null; }
}
