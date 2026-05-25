import { z } from "zod";

export const RoleSchema = z.enum(["boss", "callcenter", "pack_manager", "field"]);

export const TicketCreateSchema = z.object({
  customer_id: z.string().uuid(),
  ticket_type: z.enum(["complaint", "activation", "special", "disconnection"]),
  // complaint fields
  complaint_type: z
    .enum(["no_signal", "audio_issue", "channel_missing", "stb_issue", "billing", "activation_delay", "other"])
    .optional(),
  description: z.string().max(2000).optional(),
  screenshot_url: z.string().url().optional().or(z.literal("")),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal"),
  // activation fields
  payment_amount: z.number().positive().max(100000).optional(),
  payment_method: z.enum(["cash", "upi", "bank_transfer", "other"]).optional(),
  payment_reference: z.string().max(200).optional(),
  pack_id: z.string().uuid().optional(),
  // override
  override_reason: z.string().max(500).optional()
});

export const TicketUpdateSchema = z.object({
  status: z.enum(["open", "assigned", "in_progress", "resolved", "escalated", "cancelled"]).optional(),
  assigned_to: z.string().uuid().nullable().optional(),
  resolution_notes: z.string().max(2000).optional(),
  override_reason: z.string().max(500).optional(),
  equipment_recovered: z.array(z.string()).optional()
});

export const ImportPreviewSchema = z.object({
  network_id: z.string().uuid()
});

export const ImportCommitSchema = z.object({
  network_id: z.string().uuid(),
  rows: z.array(z.record(z.string(), z.union([z.string(), z.number(), z.null()]))).max(10000),
  column_map: z.record(z.string(), z.string())
});

export const LoginSchema = z.object({
  email: z.string().email("Enter a valid email"),
  password: z.string().min(8, "Password must be at least 8 characters")
});

export const PaymentRecordSchema = z.object({
  customer_id: z.string().uuid(),
  amount: z.number().positive().max(100000),
  payment_method: z.enum(["cash", "upi", "bank_transfer", "other"]),
  payment_reference: z.string().max(200).optional(),
  notes: z.string().max(500).optional()
});

export const ComplaintCreateSchema = z.object({
  customer_id: z.string().uuid(),
  type: z.enum([
    "no_signal",
    "audio_issue",
    "channel_missing",
    "stb_issue",
    "billing",
    "activation_delay",
    "other"
  ]),
  description: z.string().min(3).max(2000),
  priority: z.enum(["low", "normal", "high", "urgent"]).default("normal")
});

export const ComplaintResolveSchema = z.object({
  resolution_notes: z.string().min(3).max(2000)
});

export const AutomationTriggerSchema = z.object({
  customer_id: z.string().uuid(),
  plan: z.string().max(100).optional(),
  reason: z.string().max(200).optional()
});

export const CustomerSearchSchema = z.object({
  q: z.string().min(1).max(100).optional(),
  network_id: z.string().uuid().optional(),
  status: z.enum(["active", "inactive", "suspended", "expired"]).optional(),
  limit: z.coerce.number().int().positive().max(100).default(25)
});

export const CustomerCreateSchema = z.object({
  network_id: z.string().uuid(),
  full_name: z.string().min(2).max(200),
  phone: z.string().min(7).max(20),
  whatsapp: z.string().min(7).max(20).optional().or(z.literal("")),
  address: z.string().min(3).max(500),
  area: z.string().max(200).optional().or(z.literal("")),
  stb_number: z.string().min(3).max(50),
  vc_number: z.string().max(50).optional().or(z.literal("")),
  account_no: z.string().max(50).optional().or(z.literal("")),
  boc_number: z.string().max(50).optional().or(z.literal("")),
  current_plan: z.string().max(100).optional().or(z.literal("")),
  plan_expiry: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
    .optional()
    .or(z.literal("")),
  service_started_at: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
    .optional()
    .or(z.literal("")),
  monthly_amount: z.coerce.number().nonnegative().max(100000).optional(),
  notes: z.string().max(2000).optional().or(z.literal(""))
});

export const TamperReviewSchema = z.object({
  tamper_log_id: z.string().uuid(),
  action: z.enum(["dismiss", "confirm"]),
  notes: z.string().max(1000).optional()
});

export const NetworkCredsUpdateSchema = z.object({
  network_id: z.string().uuid(),
  hathway_username: z.string().min(1).max(200),
  hathway_password: z.string().min(1).max(200)
});

export const SubscriberBoxCreateSchema = z.object({
  customer_id: z.string().uuid(),
  is_main: z.boolean().default(false),
  tv_label: z.string().max(100).optional(),
  stb_number: z.string().min(3).max(50),
  vc_number: z.string().max(50).optional().or(z.literal("")),
  boc_number: z.string().max(50).optional().or(z.literal("")),
  mac_id: z.string().max(50).optional().or(z.literal("")),
  plan_id: z.string().uuid().optional().nullable(),
  current_plan_name: z.string().max(100).optional().or(z.literal("")),
  monthly_amount: z.coerce.number().nonnegative().max(100000).optional(),
  status: z.enum(["active", "inactive", "suspended", "expired", "hold"]).default("active"),
  service_started_at: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
    .optional()
    .or(z.literal("")),
  activation_date: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
    .optional()
    .or(z.literal("")),
  plan_expiry: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, "Date must be YYYY-MM-DD")
    .optional()
    .or(z.literal("")),
  notes: z.string().max(2000).optional().or(z.literal(""))
});

export const TransactionsQuerySchema = z.object({
  network_id: z.string().uuid().optional(),
  customer_id: z.string().uuid().optional(),
  kind: z.enum(["payment", "job_activate", "job_deactivate", "job_plan_change", "job_recharge", "job_dashboard_sync"]).optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  limit: z.coerce.number().int().positive().max(500).default(100)
});

export const AnalyticsQuerySchema = z.object({
  network_id: z.string().uuid().optional(),
  from: z.string().optional(),
  to: z.string().optional(),
  granularity: z.enum(["day", "week", "month"]).default("month")
});

export const CustomersExportQuerySchema = z.object({
  network_id: z.string().uuid().optional(),
  status: z.enum(["active", "inactive", "suspended", "expired"]).optional()
});
