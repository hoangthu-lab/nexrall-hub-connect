export const state = {
  user: null,
  notifUnread: 0,
};

export const ROLE_LABEL = {
  super_admin: 'Super Admin',
  comms_admin: 'Internal Communications Admin',
  hr_admin: 'HR Admin',
  employee: 'Nhân viên',
};

export function roleLabel(role) {
  return ROLE_LABEL[role] || 'Nhân viên';
}

export function isAdmin() {
  return !!state.user && state.user.role !== 'employee';
}

export function hasRole(...roles) {
  return !!state.user && roles.includes(state.user.role);
}
