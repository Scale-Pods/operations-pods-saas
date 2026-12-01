export const N8N_WORKFLOW_TEMPLATE = {
  name: "Operations Pod - CRR Google Sheets & Reorder Automation",
  nodes: [
    {
      parameters: {
        httpMethod: "POST",
        path: "crr-sync-sheets",
        options: {}
      },
      name: "Webhook Trigger",
      type: "n8n-nodes-base.webhook",
      typeVersion: 1,
      position: [240, 300]
    },
    {
      parameters: {
        authentication: "serviceAccount",
        sheetId: "={{ $json.sheet_url }}",
        range: "={{ $json.tab_name }}!A1:Z500"
      },
      name: "Google Sheets Read",
      type: "n8n-nodes-base.googleSheets",
      typeVersion: 4,
      position: [460, 300]
    },
    {
      parameters: {
        functionCode: `// Parse Sheet rows according to description and columns provided in payload\nconst rows = items[0].json;\nconst sheetType = $node["Webhook Trigger"].json.sheet_type;\n\nreturn items.map(item => ({\n  json: {\n    ...item.json,\n    sheet_type: sheetType,\n    synced_at: new Date().toISOString()\n  }\n}));`
      },
      name: "Map Sheet Columns & Intelligence",
      type: "n8n-nodes-base.function",
      typeVersion: 1,
      position: [680, 300]
    },
    {
      parameters: {
        operation: "upsert",
        table: "={{ $node[\"Webhook Trigger\"].json.tables.orders }}",
        updateKey: "source_record_id"
      },
      name: "Supabase Upsert Org Orders",
      type: "n8n-nodes-base.supabase",
      typeVersion: 1,
      position: [900, 300]
    },
    {
      parameters: {
        conditions: {
          number: [
            {
              value1: "={{ $json.days_until_reorder }}",
              operation: "smallerEqual",
              value2: 7
            }
          ]
        }
      },
      name: "If Reorder Window (<= 7 Days)",
      type: "n8n-nodes-base.if",
      typeVersion: 1,
      position: [1120, 300]
    },
    {
      parameters: {
        text: "Hi {{ $json.contact_person }}, based on your previous purchase cadence for {{ $json.preferred_product }}, would you like fresh spot pricing for your next dispatch?",
        channel: "WhatsApp"
      },
      name: "Dispatch WhatsApp / AI Voice Outreach",
      type: "n8n-nodes-base.httpRequest",
      typeVersion: 4,
      position: [1340, 220]
    }
  ],
  connections: {
    "Webhook Trigger": {
      main: [[{ node: "Google Sheets Read", type: "main", index: 0 }]]
    },
    "Google Sheets Read": {
      main: [[{ node: "Map Sheet Columns & Intelligence", type: "main", index: 0 }]]
    },
    "Map Sheet Columns & Intelligence": {
      main: [[{ node: "Supabase Upsert Org Orders", type: "main", index: 0 }]]
    },
    "Supabase Upsert Org Orders": {
      main: [[{ node: "If Reorder Window (<= 7 Days)", type: "main", index: 0 }]]
    },
    "If Reorder Window (<= 7 Days)": {
      main: [[{ node: "Dispatch WhatsApp / AI Voice Outreach", type: "main", index: 0 }]]
    }
  }
};
