import { ReorderCycleItem, CustomerHistory, Quotation, SheetConfig, OperationsModule } from '../types';

export const INITIAL_SHEETS_CONFIG: SheetConfig[] = [
  {
    id: 'sheet-1',
    type: 'previous_orders',
    name: 'Previous Orders Ledger',
    url: 'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=0',
    tabName: 'Orders_History',
    description: 'Historical records of all customer purchases spanning the last 24 months, used to calculate replenishment run-rates and reorder frequency cycles.',
    columnDetails: `• Column A: Order_ID (Unique identifier, e.g. ORD-9821)
• Column B: Customer_Name (Corporate entity or client business name)
• Column C: Order_Date (Date of confirmed dispatch/PO, YYYY-MM-DD)
• Column D: SKU_Category (e.g., MS ERW Pipes 2-inch, GI Coils 1.2mm, Structural Angles)
• Column E: Quantity_MT (Tonnage or count ordered)
• Column F: Unit_Rate_USD (Rate per metric ton / unit)
• Column G: Total_Value (Total order invoice value)
• Column H: Payment_Terms (e.g., Net 30, Advance 20%, Letter of Credit)
• Column I: Delivery_Site (Destination warehouse or project site)`,
    lastSyncedAt: '12 minutes ago',
    rowCount: 2480,
    status: 'connected',
  },
  {
    id: 'sheet-2',
    type: 'customer_contacts',
    name: 'Customer Directory & Contacts',
    url: 'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=142',
    tabName: 'Master_Clients',
    description: 'Active client contacts, procurement officers, WhatsApp numbers, email addresses, and assigned internal sales reps for rate approvals.',
    columnDetails: `• Column A: Customer_ID (Unique account code)
• Column B: Company_Name (Account name)
• Column C: Primary_Contact_Person (Procurement Manager / Director)
• Column D: WhatsApp_Number (E.164 international format, e.g. +91 98200 12345)
• Column E: Official_Email (Direct buyer email for formal quotes)
• Column F: Assigned_Sales_Rep (Internal owner for rate approval, e.g. Vikram Sharma)
• Column G: Typical_Cycle_Days (Estimated days between reorders, e.g. 21)
• Column H: Preferred_Grades (e.g. IS 2062 E250, Fe 500D)
• Column I: Opt_In_Status (Consent confirmed for WhatsApp/AI Voice)`,
    lastSyncedAt: '12 minutes ago',
    rowCount: 340,
    status: 'connected',
  },
  {
    id: 'sheet-3',
    type: 'custom',
    name: 'Product Catalog & Base Rates',
    url: 'https://docs.google.com/spreadsheets/d/1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgvE2upms/edit#gid=889',
    tabName: 'Daily_Price_Matrix',
    description: 'Benchmark spot market rates, standard length/gauge specs, and minimum order quantities to pre-populate quote drafts.',
    columnDetails: `• Column A: Item_Code (Unique SKU)
• Column B: Description (e.g., Heavy Duty Galvanized Steel Conduit 25mm)
• Column C: Baseline_Rate_MT (Current benchmark rate)
• Column D: MOQ (Minimum order quantity in MT)
• Column E: Available_Stock (Warehouse physical availability status)`,
    lastSyncedAt: '35 minutes ago',
    rowCount: 120,
    status: 'connected',
  }
];

export const MOCK_REORDER_CYCLES: ReorderCycleItem[] = [
  {
    id: 'rc-101',
    customerId: 'cust-1',
    customerName: 'Apex Infra Projects Ltd.',
    contactPerson: 'Rajesh Singhania',
    phone: '+91 98201 44520',
    email: 'procurement@apexinfra.com',
    salesRep: 'Vikram Sharma',
    productPreference: 'ERW Structural Steel Pipes 100x100mm (Grade IS 4923)',
    lastOrderDate: '2024-10-18',
    lastOrderQuantity: '45 MT',
    lastOrderValue: 34200,
    predictedReorderDate: '2024-11-25',
    daysUntilReorder: 1,
    reorderProbability: 94,
    stage: 'interest_captured',
    currentTouchpoint: 'Day 1 Touchpoint: WhatsApp Interest Recorded via CRR Portal',
    nextScheduledTouchpoint: 'Salesperson Confirm Spot Rates & Issue Quotation',
    interestCapturedNote: 'Buyer opened WhatsApp quote prompt, clicked "Interested: Need 50 MT delivery before Dec 5". Requested rate update.',
    rateStatus: 'pending_salesperson',
    suggestedUnitRate: 760,
    confirmedUnitRate: undefined,
    quoteAmount: 38000,
    quoteValidityDays: 7
  },
  {
    id: 'rc-102',
    customerId: 'cust-2',
    customerName: 'Metro Fabrication Works',
    contactPerson: 'Karan Mehra',
    phone: '+91 98112 77890',
    email: 'karan@metrofab.in',
    salesRep: 'Pooja Verma',
    productPreference: 'Hot Rolled Steel Coils (2.5mm x 1250mm)',
    lastOrderDate: '2024-10-24',
    lastOrderQuantity: '30 MT',
    lastOrderValue: 24600,
    predictedReorderDate: '2024-11-26',
    daysUntilReorder: 2,
    reorderProbability: 88,
    stage: 'day0_outreach',
    currentTouchpoint: 'Day 0 Outreach: AI Voice Call Dispatched & Delivered',
    nextScheduledTouchpoint: 'Day 1 WhatsApp Catalog follow-up scheduled tomorrow 10:30 AM',
    interestCapturedNote: 'AI call completed (48s): Buyer indicated they are reviewing site requirements this afternoon.',
    rateStatus: 'not_requested',
    suggestedUnitRate: 820,
    quoteAmount: 24600,
  },
  {
    id: 'rc-103',
    customerId: 'cust-3',
    customerName: 'Navkar Pipeline Systems',
    contactPerson: 'Dharmesh Shah',
    phone: '+91 97233 11840',
    email: 'dshah@navkarpipes.com',
    salesRep: 'Vikram Sharma',
    productPreference: 'Seamless Boiler Tubes (ASTM A106 Grade B)',
    lastOrderDate: '2024-10-05',
    lastOrderQuantity: '18 MT',
    lastOrderValue: 21600,
    predictedReorderDate: '2024-11-23',
    daysUntilReorder: -1,
    reorderProbability: 92,
    stage: 'quote_sent',
    currentTouchpoint: 'Day 3 Touchpoint: Official Quotation #QT-2024-884 Sent via WhatsApp + Email',
    nextScheduledTouchpoint: 'Follow-up Call / Closing in 24 hours',
    interestCapturedNote: 'Rate confirmed by Vikram Sharma ($1,210/MT). Quote viewed 3 times by Dharmesh.',
    rateStatus: 'quote_dispatched',
    suggestedUnitRate: 1200,
    confirmedUnitRate: 1210,
    quoteAmount: 21780,
    quoteValidityDays: 5
  },
  {
    id: 'rc-104',
    customerId: 'cust-4',
    customerName: 'Zenith Engineering Corp',
    contactPerson: 'Aditi Deshmukh',
    phone: '+91 98450 99812',
    email: 'adeshmukh@zenitheng.com',
    salesRep: 'Arjun Nair',
    productPreference: 'GI Corrugated Sheets (0.80mm Thickness)',
    lastOrderDate: '2024-10-12',
    lastOrderQuantity: '60 MT',
    lastOrderValue: 51000,
    predictedReorderDate: '2024-11-28',
    daysUntilReorder: 4,
    reorderProbability: 79,
    stage: 'prediction_due',
    currentTouchpoint: 'Pre-outreach Analysis: Order replenishment due within 4 days',
    nextScheduledTouchpoint: 'Day 0 Automated Outreach scheduled for Nov 27, 09:30 AM',
    rateStatus: 'not_requested',
    suggestedUnitRate: 850,
  },
  {
    id: 'rc-105',
    customerId: 'cust-5',
    customerName: 'Bharat heavy Structures',
    contactPerson: 'Sunil Rao',
    phone: '+91 99001 22334',
    email: 's.rao@bharatstructures.org',
    salesRep: 'Vikram Sharma',
    productPreference: 'Mild Steel Beams & Heavy Channels (ISMC 200)',
    lastOrderDate: '2024-09-29',
    lastOrderQuantity: '80 MT',
    lastOrderValue: 68800,
    predictedReorderDate: '2024-11-19',
    daysUntilReorder: -5,
    reorderProbability: 96,
    stage: 'order_confirmed',
    currentTouchpoint: 'Order Confirmed: PO #BHS-PO-771 Received ($71,200)',
    nextScheduledTouchpoint: 'Dispatched to P4 Procurement & P5 Inventory Ledger',
    interestCapturedNote: 'Closed reorder cycle in 4 days. Full quantity booked.',
    rateStatus: 'quote_dispatched',
    confirmedUnitRate: 860,
    quoteAmount: 71200
  }
];

export const MOCK_CUSTOMERS: CustomerHistory[] = [
  {
    id: 'cust-1',
    customerName: 'Apex Infra Projects Ltd.',
    entityName: 'Apex Infrastructure Private Limited',
    phone: '+91 98201 44520',
    email: 'procurement@apexinfra.com',
    city: 'Mumbai',
    averageCycleDays: 28,
    totalOrdersCount: 24,
    lifetimeValue: 840000,
    preferredProducts: ['ERW Structural Steel Pipes', 'MS Hollow Sections'],
    lastOrderDate: '2024-10-18',
    nextPredictedDate: '2024-11-25',
    healthScore: 'healthy',
    salesRep: 'Vikram Sharma'
  },
  {
    id: 'cust-2',
    customerName: 'Metro Fabrication Works',
    entityName: 'Metro Industrial Fab LLP',
    phone: '+91 98112 77890',
    email: 'karan@metrofab.in',
    city: 'Delhi NCR',
    averageCycleDays: 32,
    totalOrdersCount: 16,
    lifetimeValue: 395000,
    preferredProducts: ['Hot Rolled Coils 2.5mm', 'HR Sheets'],
    lastOrderDate: '2024-10-24',
    nextPredictedDate: '2024-11-26',
    healthScore: 'healthy',
    salesRep: 'Pooja Verma'
  },
  {
    id: 'cust-3',
    customerName: 'Navkar Pipeline Systems',
    entityName: 'Navkar Global Pipes Pvt Ltd',
    phone: '+91 97233 11840',
    email: 'dshah@navkarpipes.com',
    city: 'Ahmedabad',
    averageCycleDays: 45,
    totalOrdersCount: 12,
    lifetimeValue: 260000,
    preferredProducts: ['Seamless Boiler Tubes', 'Alloy Steel Fittings'],
    lastOrderDate: '2024-10-05',
    nextPredictedDate: '2024-11-23',
    healthScore: 'at_risk',
    salesRep: 'Vikram Sharma'
  },
  {
    id: 'cust-4',
    customerName: 'Zenith Engineering Corp',
    entityName: 'Zenith Heavy Engineering Inc',
    phone: '+91 98450 99812',
    email: 'adeshmukh@zenitheng.com',
    city: 'Bengaluru',
    averageCycleDays: 42,
    totalOrdersCount: 9,
    lifetimeValue: 460000,
    preferredProducts: ['GI Corrugated Sheets', 'Zinc Coated Coils'],
    lastOrderDate: '2024-10-12',
    nextPredictedDate: '2024-11-28',
    healthScore: 'healthy',
    salesRep: 'Arjun Nair'
  },
  {
    id: 'cust-5',
    customerName: 'Bharat heavy Structures',
    entityName: 'Bharat Structures & Bridges Ltd',
    phone: '+91 99001 22334',
    email: 's.rao@bharatstructures.org',
    city: 'Hyderabad',
    averageCycleDays: 52,
    totalOrdersCount: 31,
    lifetimeValue: 2130000,
    preferredProducts: ['Mild Steel Beams', 'ISMC Heavy Channels', 'Plates 20mm'],
    lastOrderDate: '2024-09-29',
    nextPredictedDate: '2024-11-19',
    healthScore: 'healthy',
    salesRep: 'Vikram Sharma'
  }
];

export const MOCK_QUOTATIONS: Quotation[] = [
  {
    id: 'qt-101',
    quoteNumber: 'QT-2024-884',
    customerId: 'cust-3',
    customerName: 'Navkar Pipeline Systems',
    contactPerson: 'Dharmesh Shah',
    salesRep: 'Vikram Sharma',
    items: [
      {
        description: 'Seamless Boiler Tubes (ASTM A106 Gr B, 2-inch OD)',
        quantity: 18,
        unit: 'MT',
        rate: 1210,
        amount: 21780
      }
    ],
    subtotal: 21780,
    tax: 3920.4,
    total: 25700.4,
    status: 'delivered',
    channelDelivered: 'both',
    validUntil: '2024-11-28',
    createdAt: '2024-11-23 11:45 AM'
  },
  {
    id: 'qt-102',
    quoteNumber: 'QT-2024-883',
    customerId: 'cust-5',
    customerName: 'Bharat heavy Structures',
    contactPerson: 'Sunil Rao',
    salesRep: 'Vikram Sharma',
    items: [
      {
        description: 'Mild Steel Beams ISMC 200 Grade E250',
        quantity: 80,
        unit: 'MT',
        rate: 860,
        amount: 68800
      },
      {
        description: 'Standard Loading & Weighment Charges',
        quantity: 1,
        unit: 'Lot',
        rate: 2400,
        amount: 2400
      }
    ],
    subtotal: 71200,
    tax: 12816,
    total: 84016,
    status: 'accepted',
    channelDelivered: 'whatsapp',
    validUntil: '2024-11-25',
    createdAt: '2024-11-20 03:15 PM'
  }
];

export const OPERATIONS_MODULES: OperationsModule[] = [
  {
    id: 'm1_p1',
    code: 'P1',
    name: 'Customer Reorder & Quotation Engine (CRR)',
    subtitle: 'Predict orders, multi-touchpoint sequence, rate alerts & instant quotes',
    basedOn: 'ZV Steels (CRR Manager)',
    status: 'active',
    minPlan: 'basic'
  },
  {
    id: 'm1_p2',
    code: 'P2',
    name: 'Customer Care & Service Desk',
    subtitle: 'Ticket routing, SLAs, renewal reminders & dormant re-engagement',
    basedOn: 'Spectra',
    status: 'available',
    minPlan: 'free'
  },
  {
    id: 'm2_p3',
    code: 'P3',
    name: 'Transaction & Deal Coordination',
    subtitle: 'Contract-to-close milestones, Digital Vault folders & compliance checks',
    basedOn: 'Bennett Realty',
    status: 'available',
    minPlan: 'basic'
  },
  {
    id: 'm3_p4',
    code: 'P4',
    name: 'Procurement, Document Verification & Audit Control',
    subtitle: 'Smart Import PO logs, OCR, fuzzy matching, GST cross-checks (India)',
    basedOn: 'Prime Horizon & ZV Steels',
    status: 'available',
    minPlan: 'growth'
  },
  {
    id: 'm3_p5',
    code: 'P5',
    name: 'Inventory, Traceability & Stock Intelligence',
    subtitle: 'Stock ledger, immutable lot identities, offcuts, MTC & Tally sync',
    basedOn: 'Sambhav Pipes',
    status: 'available',
    minPlan: 'enterprise'
  },
  {
    id: 'm4_p6',
    code: 'P6',
    name: 'Operational Analytics & AI Business Assistant',
    subtitle: 'Turnover dashboards, SOP knowledge assistant & Tally reflection',
    basedOn: 'Sambhav Pipes & Bennett Realty',
    status: 'available',
    minPlan: 'free'
  }
];
