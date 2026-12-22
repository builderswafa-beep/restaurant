/** Landing page copy. Only list what the product does today. */

export type TourStop = { time: string; place: string; title: string; body: string; points: string[]; side: "left" | "right" };

/** One evening, in order. Matches SHOTS in scene/stage.ts (the first entry is shot 1). */
export const TOUR: TourStop[] = [
  {
    time: "5:30 pm",
    place: "Table 6",
    title: "A guest scans the table",
    body: "The menu opens in their phone browser. There is no app to install.",
    points: [
      "Dishes in 3D, or placed on the table in AR",
      "Sizes, add-ons and notes for the kitchen",
      "One tap to call a waiter, ask for water or get the bill",
      "Optional table PIN, so only seated guests can order",
    ],
    side: "left",
  },
  {
    time: "5:32 pm",
    place: "Kitchen",
    title: "The ticket is already on the screen",
    body: "Each station sees its own dishes, with a timer on every order.",
    points: [
      "Accept, start and ready in one tap each",
      "A sound for every new ticket",
      "Late orders stand out",
      "Mark a dish sold out and it leaves the menu",
    ],
    side: "right",
  },
  {
    time: "6:45 pm",
    place: "Dining floor",
    title: "Waiters see the whole room",
    body: "A live floor plan shows which table is eating, waiting or ready to pay.",
    points: [
      "Take orders at the table on any phone",
      "Answer guest requests as they come in",
      "Book tables without double-booking",
      "Each role gets its own full-screen view",
    ],
    side: "left",
  },
  {
    time: "7:20 pm",
    place: "Delivery",
    title: "Swiggy and Zomato join the same line",
    body: "Delivery orders arrive through UrbanPiper and cook alongside table orders.",
    points: ["One kitchen screen for every channel", "Each order shows where it came from", "Takeaway orders go in at the counter"],
    side: "right",
  },
  {
    time: "8:50 pm",
    place: "Counter",
    title: "The bill adds itself up",
    body: "Everything the table ordered is already on it, with tax and service charge worked out.",
    points: [
      "Cash, card or UPI, with a QR code for the amount",
      "Split a bill evenly between up to 12 people",
      "Large discounts wait for a manager's approval",
      "Cash register opens, closes and reconciles",
    ],
    side: "left",
  },
  {
    time: "9:15 pm",
    place: "Front door",
    title: "Good evenings turn into regulars",
    body: "Guests leave with points, and a reason to use them.",
    points: ["Loyalty points and scratch card rewards", "Welcome credit in a guest wallet", "Coupons and member offers", "Happy guests are invited to review you on Google"],
    side: "right",
  },
  {
    time: "10:30 pm",
    place: "Stockroom",
    title: "The shelves have been counting too",
    body: "Every dish sold takes its ingredients out of stock, by recipe.",
    points: ["Low stock alerts before you run out", "Suppliers and purchase orders", "Transfers between branches", "Wastage and every movement on record"],
    side: "left",
  },
  {
    time: "11:40 pm",
    place: "Office",
    title: "You close up knowing how it went",
    body: "Sales, best sellers and payments are ready when the last bill is.",
    points: ["Ask the AI assistant about your own numbers", "Reports to download for your accountant", "Staff permissions, role by role", "All your branches under one login"],
    side: "right",
  },
];

/** The changing line of the headline: "Run every … from one place." The roll in landing.css is timed for six. */
export const HEADLINE = ["order", "table", "kitchen ticket", "bill", "delivery", "branch"];

/** The complete feature list, set as a restaurant menu. */
export const CARD: { course: string; items: [name: string, detail: string][] }[] = [
  {
    course: "For your guests",
    items: [
      ["QR ordering", "A code for each table, ready to print"],
      ["3D and AR dishes", "Upload a model and guests can turn it around"],
      ["Live order status", "From sent to served, on their phone"],
      ["Guest requests", "Waiter, water, cutlery or the bill"],
      ["Pay by UPI", "Straight from the phone at the table"],
      ["Guest accounts", "Bills, points and wallet in one place"],
      ["Loyalty and scratch cards", "You set the points and the prizes"],
      ["Coupons and offers", "Shown on the menu while they run"],
      ["Reviews", "Private feedback, then on to Google"],
    ],
  },
  {
    course: "For your team",
    items: [
      ["Kitchen display", "Tickets by station, with timers"],
      ["Waiter screen", "Tables, orders and service calls"],
      ["Live floor plan", "Your rooms, laid out as they are"],
      ["Reservations", "Overlapping bookings are blocked"],
      ["POS and billing", "Dine-in and takeaway"],
      ["Split bills and discounts", "With approvals where you want them"],
      ["Payments and refunds", "Cash, card, UPI, Razorpay or Stripe"],
      ["Swiggy and Zomato", "Connected through UrbanPiper"],
      ["Alerts with sound", "New orders, calls and payments"],
    ],
  },
  {
    course: "For you",
    items: [
      ["Menu editor", "Photos, sizes, add-ons, allergens"],
      ["Inventory and recipes", "Stock goes down as dishes sell"],
      ["Suppliers", "Purchase orders and deliveries"],
      ["Analytics", "Thirty days of sales at a glance"],
      ["Reports", "Invoices, payments and stock as CSV"],
      ["AI assistant", "Answers from your live data"],
      ["Staff and permissions", "Roles you can fine-tune"],
      ["Branches", "Own prices, stock and staff"],
      ["Tax and branding", "GST rules, your logo and colours"],
    ],
  },
];

/**
 * WhatsApp number for Dinezoq support: country code first, digits only.
 * While it is empty the WhatsApp button stays hidden.
 */
export const SUPPORT_WHATSAPP: string = "917483830582";
