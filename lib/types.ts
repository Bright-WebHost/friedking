export type OrderType = 'pickup' | 'delivery' | 'dine-in'
export type PaymentMethod = 'cash'

export interface Branch {
  id: string
  slug: string
  name: string
  address: string | null
  phone: string | null
  /** "12:00:00" (Postgres time) */
  opensAt: string | null
  closesAt: string | null
}

export interface MenuCategory {
  id: string
  name: string
}

export interface MenuItem {
  id: string
  name: string
  description: string | null
  /** Price in paise before GST (Rs 1 = 100 paise) */
  pricePaise: number
  imageUrl: string | null
  isVeg: boolean
  categoryId: string
  /** Pinned in Dashboard > Menu: shown in the Recommended section of the customer menu */
  featured?: boolean
  /** Set only while a per-customer limit applies today (launch offers): max quantity per order. */
  maxPerOrder?: number
}

export interface CartItem {
  item: MenuItem
  quantity: number
  specialNote?: string
}

export interface OrderTotals {
  subtotalPaise: number
  gstPaise: number
  totalPaise: number
}

/** What the browser sends to POST /api/order. Prices are NOT sent: the server reads them from the DB. */
export interface PlaceOrderPayload {
  branchSlug: string
  customerName: string
  /** Ignored when linkToken is valid: the phone stored for that WhatsApp link is used instead. */
  customerPhone: string
  /** Token from the WhatsApp menu link (?t=). Proves the order comes from that WhatsApp number. */
  linkToken?: string | null
  /** Secret from /api/verify/start once the customer has sent the VERIFY message on WhatsApp. */
  verifySecret?: string | null
  orderType: OrderType
  deliveryAddress: string | null
  /** 6-digit pincode of a delivery address. */
  deliveryPincode?: string | null
  /** Table number for dine-in orders (website QR on the table). Dine-in orders skip the WhatsApp OTP. */
  tableNumber?: number | null
  paymentMethod: PaymentMethod
  specialInstructions: string | null
  idempotencyKey: string
  items: Array<{ itemId: string; quantity: number; note?: string }>
  /** Use reward points on this order. The server decides how many (balance and the program's cap). */
  redeemPoints?: boolean
}

export interface PlacedOrder {
  orderId: string
  orderNumber: number
  totalPaise: number
  /** Reward points used, when any. */
  pointsRedeemed?: number
}
