export const RESOURCES = [
  'company',
  'user',
  'role',
  'lead',
  'customer',
  'deal',
  'pipeline',
  'activity',
  'target',
  'audit',
  'dashboard',
  'group',
  'product',
  'supplier',
  'inventory',
  'purchase',
  'quotation',
  'invoice',
  'payment',
  'expense',
  'finance',
  'calendar',
  'note',
  'board',
  'integration',
] as const;

export const ACTIONS = ['create', 'read', 'update', 'delete', 'approve', 'export', 'manage_settings'] as const;

// Extra scoping permissions: without them users only see records assigned to / owned by them.
const EXTRA = ['lead:view_all', 'deal:view_all'];

export const ALL_PERMISSIONS: string[] = [
  ...RESOURCES.flatMap((r) => ACTIONS.map((a) => `${r}:${a}`)),
  ...EXTRA,
];

const crud = (r: string) => [`${r}:create`, `${r}:read`, `${r}:update`, `${r}:delete`];
const rw = (r: string) => [`${r}:create`, `${r}:read`, `${r}:update`];
// Calendar, notes and idea boards are available to every internal role; people edit their own items.
const collab = [...crud('calendar'), ...crud('note'), ...crud('board')];

const salesManager = [
  ...crud('lead'),
  ...crud('customer'),
  ...crud('deal'),
  ...crud('activity'),
  ...crud('target'),
  ...rw('pipeline'),
  'pipeline:delete',
  'lead:export',
  'customer:export',
  'deal:export',
  'lead:approve',
  'deal:approve',
  'lead:view_all',
  'deal:view_all',
  'dashboard:read',
  'user:read',
  ...crud('quotation'),
  'quotation:approve',
  'quotation:export',
  'product:read',
  'invoice:read',
  'invoice:create',
  'invoice:update',
  'payment:read',
];

export interface RoleDef {
  key: string;
  name: string;
  description: string;
  orgWide: boolean;
  permissions: string[];
}

const GROUP_ONLY = ['company:create', 'company:delete', ...ACTIONS.map((a) => `group:${a}`)];

const BASE_ROLES: RoleDef[] = [
  {
    key: 'super_admin',
    name: 'Super Admin',
    description: 'Full access to every company and system setting',
    orgWide: true,
    permissions: ALL_PERMISSIONS,
  },
  {
    key: 'group_admin',
    name: 'Group Admin',
    description: 'Manages all companies in the group',
    orgWide: true,
    permissions: ALL_PERMISSIONS.filter((p) => p !== 'company:delete'),
  },
  {
    key: 'company_admin',
    name: 'Company Admin',
    description: 'Administers a single company',
    orgWide: false,
    permissions: ALL_PERMISSIONS.filter((p) => !GROUP_ONLY.includes(p)),
  },
  { key: 'sales_manager', name: 'Sales Manager', description: 'Leads, pipeline and team targets', orgWide: false, permissions: salesManager },
  {
    key: 'sales_executive',
    name: 'Sales Executive',
    description: 'Works own leads, deals and activities',
    orgWide: false,
    permissions: [...rw('lead'), ...rw('customer'), ...rw('deal'), ...rw('activity'), ...rw('quotation'), 'product:read', 'invoice:read', 'pipeline:read', 'target:read', 'dashboard:read'],
  },
  {
    key: 'marketing_manager',
    name: 'Marketing Manager',
    description: 'Lead generation and campaign performance',
    orgWide: false,
    permissions: [...rw('lead'), 'lead:export', 'lead:view_all', 'customer:read', 'activity:read', 'pipeline:read', 'dashboard:read'],
  },
  {
    key: 'finance_manager',
    name: 'Finance Manager',
    description: 'Invoicing, payments, expenses, inventory and purchasing',
    orgWide: false,
    permissions: [
      'customer:read', 'deal:read', 'deal:export', 'deal:view_all', 'dashboard:read', 'target:read',
      ...crud('product'), ...crud('supplier'), ...crud('invoice'), ...crud('expense'), ...crud('purchase'),
      'payment:create', 'payment:read', 'payment:delete',
      'inventory:read', 'inventory:create',
      'quotation:read', 'quotation:approve', 'quotation:export',
      'invoice:export', 'expense:export', 'finance:read', 'finance:export', 'purchase:approve',
    ],
  },
  { key: 'hr_manager', name: 'HR Manager', description: 'People management', orgWide: false, permissions: ['user:read'] },
  {
    key: 'project_manager',
    name: 'Project Manager',
    description: 'Delivery teams',
    orgWide: false,
    permissions: ['customer:read', 'deal:read', 'deal:view_all', 'product:read'],
  },
  { key: 'employee', name: 'Employee', description: 'Standard employee', orgWide: false, permissions: [] },
  { key: 'customer', name: 'Customer', description: 'External customer portal user', orgWide: false, permissions: [] },
];

const NO_COLLAB = ['super_admin', 'group_admin', 'company_admin', 'customer'];
const ROLE_EXTRA: Record<string, string[]> = {
  sales_manager: ['integration:read'],
  marketing_manager: ['integration:read'],
};

export const ROLE_DEFS: RoleDef[] = BASE_ROLES.map((r) =>
  NO_COLLAB.includes(r.key) ? r : { ...r, permissions: [...new Set([...r.permissions, ...collab, ...(ROLE_EXTRA[r.key] ?? [])])] },
);
