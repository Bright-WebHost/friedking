export interface SuperBranch {
  id: string
  name: string
  slug: string
  city: string | null
  opens_at: string | null
  closes_at: string | null
  project: 'primary' | 'secondary'
}

export interface LiveRow {
  branch_id: string
  pending_count: number
  preparing_count: number
  ready_count: number
  live_delivery: number
  live_pickup: number
  live_dinein: number
}

export interface MetricRow {
  branch_id: string
  orders_count: number
  cancelled_count: number
  revenue_paise: number
  aggregator_paise: number
  expenses_paise: number
  delivery_count: number
  delivery_paise: number
  pickup_count: number
  pickup_paise: number
  dinein_count: number
  dinein_paise: number
  cash_paise: number
  upi_paise: number
}

export interface DailyRow {
  branch_id: string
  day: string
  orders_count: number
  revenue_paise: number
  expenses_paise: number
}

export interface HeatmapRow {
  branch_id: string
  dow: number
  hour: number
  orders_count: number
  revenue_paise: number
}

export interface TopItemRow {
  branch_id: string
  name: string
  qty: number
  revenue_paise: number
}

export interface BlastRow {
  branch_id: string
  total: number
  pending: number
  sent: number
  delivered: number
  read: number
  failed: number
  month_sent: number
  monthly_limit: number
}

export interface CompareRow {
  period: 'today' | 'yesterday' | 'this_week' | 'last_week' | 'this_month' | 'last_month'
  branch_id: string
  orders_count: number
  revenue_paise: number
  expenses_paise: number
}

export interface SuperOverviewResponse {
  adminName: string
  range: string
  generatedAt: string
  warnings: string[]
  branches: SuperBranch[]
  live: LiveRow[]
  metrics: MetricRow[]
  daily: DailyRow[]
  heatmap: HeatmapRow[]
  topItems: TopItemRow[]
  blasts: BlastRow[]
  compare: CompareRow[]
}

export interface BranchControls {
  id: string
  name: string
  slug: string
  city: string | null
  settings: Record<string, string>
}

export interface StaffMember {
  user_id: string
  branch_id: string | null
  branch_slug: string | null
  branch_name: string | null
  role: string
  name: string | null
  email: string | null
  is_active: boolean | null
  created_at: string
}

export interface SuperShiftReportSettings {
  super_shift_report_enabled: string
  super_shift_report_time: string
  super_shift_report_numbers: string
  super_shift_report_last_status: string
}

export interface ControlsResponse {
  branches: BranchControls[]
  staff: StaffMember[]
  warnings: string[]
  superShiftReport: SuperShiftReportSettings
}
