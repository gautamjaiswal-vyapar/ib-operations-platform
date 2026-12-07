export const datasets = {
  sales: {
    name: "Regional sales",
    description: "Weekly revenue and order activity across four operating regions.",
    updated: "20 Nov 2026, 10:30",
    rows: [
      ["North", "W1", 128400, 486, 0.91], ["North", "W2", 142800, 519, 0.94],
      ["North", "W3", 137200, 504, 0.92], ["North", "W4", 155600, 548, 0.96],
      ["South", "W1", 103500, 401, 0.86], ["South", "W2", 119200, 438, 0.89],
      ["South", "W3", 126900, 463, 0.91], ["South", "W4", 132400, 477, 0.93],
      ["East", "W1", 151800, 522, 0.93], ["East", "W2", 148100, 516, 0.92],
      ["East", "W3", 163400, 559, 0.95], ["East", "W4", 171200, 582, 0.97],
      ["West", "W1", 114600, 432, 0.88], ["West", "W2", 121900, 451, 0.90],
      ["West", "W3", 130700, 478, 0.92], ["West", "W4", 145300, 509, 0.94]
    ],
    fields: [
      { key: "region", label: "Region", type: "dimension", index: 0 },
      { key: "week", label: "Week", type: "dimension", index: 1 },
      { key: "revenue", label: "Revenue", type: "measure", index: 2, format: "currency" },
      { key: "orders", label: "Orders", type: "measure", index: 3, format: "number" },
      { key: "sla", label: "SLA met", type: "measure", index: 4, format: "percent" }
    ]
  },
  agents: {
    name: "Agent performance",
    description: "Monthly portfolio performance for field agents and partner channels.",
    updated: "19 Nov 2026, 17:45",
    rows: [
      ["Aarav", "Direct", 92000, 38, 0.94], ["Diya", "Partner", 118000, 45, 0.91],
      ["Kabir", "Direct", 136000, 51, 0.97], ["Meera", "Digital", 87000, 36, 0.89],
      ["Nisha", "Partner", 124000, 48, 0.95], ["Rohan", "Digital", 101000, 42, 0.92],
      ["Tara", "Direct", 143000, 54, 0.98], ["Vihaan", "Partner", 109000, 43, 0.90]
    ],
    fields: [
      { key: "agent", label: "Agent", type: "dimension", index: 0 },
      { key: "channel", label: "Channel", type: "dimension", index: 1 },
      { key: "revenue", label: "Revenue", type: "measure", index: 2, format: "currency" },
      { key: "orders", label: "Orders", type: "measure", index: 3, format: "number" },
      { key: "sla", label: "SLA met", type: "measure", index: 4, format: "percent" }
    ]
  },
  journeys: {
    name: "Geo customer journeys",
    description: "Map-ready locations and three-stage acquisition flows.",
    updated: "23 Nov 2026, 12:00",
    rows: [
      ["Mumbai", 19.076, 72.8777, "Digital", "West", "Won", 125000],
      ["Pune", 18.5204, 73.8567, "Partner", "West", "In review", 72000],
      ["Delhi", 28.6139, 77.209, "Direct", "North", "Won", 98000],
      ["Jaipur", 26.9124, 75.7873, "Partner", "North", "Lost", 41000],
      ["Bengaluru", 12.9716, 77.5946, "Digital", "South", "Won", 138000],
      ["Chennai", 13.0827, 80.2707, "Direct", "South", "In review", 83000],
      ["Kolkata", 22.5726, 88.3639, "Digital", "East", "Won", 91000],
      ["Bhubaneswar", 20.2961, 85.8245, "Partner", "East", "Lost", 36000]
    ],
    fields: [
      { key: "location", label: "Location", type: "dimension", index: 0 },
      { key: "latitude", label: "Latitude", type: "measure", index: 1 },
      { key: "longitude", label: "Longitude", type: "measure", index: 2 },
      { key: "channel", label: "Channel", type: "dimension", index: 3 },
      { key: "region", label: "Region", type: "dimension", index: 4 },
      { key: "outcome", label: "Outcome", type: "dimension", index: 5 },
      { key: "revenue", label: "Revenue", type: "measure", index: 6, format: "currency" }
    ]
  }
};

export const visualTypes = [
  { id: "bar", label: "Bar chart", icon: "▥" },
  { id: "line", label: "Line chart", icon: "⌁" },
  { id: "donut", label: "Donut chart", icon: "◔" },
  { id: "table", label: "Table", icon: "▦" }
];
