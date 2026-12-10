export type PlanTier = 'free' | 'basic' | 'growth' | 'enterprise';

export interface SheetConfig {
  id: string;
  type: 'previous_orders' | 'customer_contacts' | 'custom';
  sourceKind?: 'google_sheet' | 'csv' | 'excel' | 'pdf';
  name: string;
  url: string;
  tabName: string;
  description: string;
  columnDetails: string;
  fileName?: string;
  fileBase64?: string;
  parsedHeaders?: string[];
  parsedRows?: Record<string, any>[];
  lastSyncedAt?: string;
  rowCount?: number;
  status: 'connected' | 'syncing' | 'error' | 'pending';
}

export interface OnboardingData {
  orgName: string;
  orgSlug: string;
  industry: string;
  currency: string;
  predictionWindowDays: number;
  primarySalesContact: string;
  salesEmail: string;
  sheets: SheetConfig[];
  n8nWebhookUrl: string;
  supabaseUrl: string;
  supabaseAnonKey: string;
  channels: {
    email: boolean;
    whatsapp: boolean;
    voice: boolean;
  };
  touchpoints?: {
    day: string;
    title: string;
    channel: string;
    desc: string;
  }[];
}

export interface TenantOrganization {
  id: string;
  orgName: string;
  orgSlug: string;
  industry: string;
  currency: string;
  salesRep: string;
  salesEmail: string;
  tables: {
    orders: string;
    predictions: string;
    outreach: string;
  };
  provisionedInSupabase: boolean;
  createdAt: string;
}

export type OutreachStage = 
  | 'prediction_due'
  | 'day0_outreach'
  | 'interest_captured'
  | 'rate_requested'
  | 'quote_sent'
  | 'order_confirmed'
  | 'dormant';

export interface ReorderCycleItem {
  id: string;
  customerId: string;
  customerName: string;
  contactPerson: string;
  phone: string;
  email: string;
  salesRep: string;
  productPreference: string;
  lastOrderDate: string;
  lastOrderQuantity: string;
  lastOrderValue: number;
  predictedReorderDate: string;
  predictedOrderQuantity?: number;
  quantityUnit?: string;
  averageOrderQuantity?: number;
  averageOrderIntervalDays?: number;
  cadence?: string;
  trend?: 'growing' | 'stable' | 'declining';
  alertType?: string;
  tier?: string;
  aiReasoning?: string;
  actionMessage?: string;
  daysUntilReorder: number;
  reorderProbability: number; // percentage
  stage: OutreachStage;
  currentTouchpoint: string;
  nextScheduledTouchpoint: string;
  interestCapturedNote?: string;
  rateStatus?: 'pending_salesperson' | 'rates_confirmed' | 'quote_dispatched' | 'not_requested';
  suggestedUnitRate?: number;
  confirmedUnitRate?: number;
  quoteAmount?: number;
  quoteValidityDays?: number;
  currency?: string;
  /** True only when this customer's own order data contains prices or amounts */
  hasMoney?: boolean;
  /** Predicted value of the next order; undefined when the data has no money */
  predictedValue?: number;
  daysSinceLastOrder?: number;
  lowConfidence?: boolean;
}

export type OutreachStatus = 'scheduled' | 'sent' | 'delivered' | 'read' | 'replied' | 'failed';

export interface OutreachRecord {
  id: string;
  channel: string;
  outreach_status: OutreachStatus | string;
  touchpoint_number: number;
  message_content: string;
  response_message?: string | null;
  contacted_at?: string | null;
  responded_at?: string | null;
  direction?: string | null;
}

export interface CustomerHistory {
  id: string;
  customerName: string;
  entityName: string;
  phone: string;
  email: string;
  city: string;
  averageCycleDays: number;
  totalOrdersCount: number;
  lifetimeValue: number;
  totalOrderedQuantity?: number;
  quantityUnit?: string;
  preferredProducts: string[];
  lastOrderDate: string;
  nextPredictedDate: string;
  healthScore: 'healthy' | 'at_risk' | 'dormant';
  salesRep: string;
}

export interface Quotation {
  id: string;
  quoteNumber: string;
  customerId: string;
  customerName: string;
  contactPerson: string;
  salesRep: string;
  items: {
    description: string;
    quantity: number;
    unit: string;
    rate: number;
    amount: number;
  }[];
  subtotal: number;
  tax: number;
  total: number;
  status: 'draft' | 'pending_approval' | 'delivered' | 'accepted' | 'expired';
  channelDelivered: 'whatsapp' | 'email' | 'both';
  validUntil: string;
  createdAt: string;
  currency?: string;
  sentAt?: string;
  acceptedAt?: string;
  acceptedBy?: string;
  poReference?: string;
  deliveryStatus?: string;
}

export interface OperationsModule {
  id: string;
  code: string;
  name: string;
  subtitle: string;
  basedOn: string;
  status: 'active' | 'available' | 'locked';
  minPlan: PlanTier;
}
