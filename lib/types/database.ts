import type { ProductVariantOptions } from '@/lib/utils/variants';

export type Category = {
  id: string;
  name: string;
  created_at: string;
};

export type Product = {
  id: string;
  title: string;
  description: string;
  price: number;
  mrp?: number | null;
  cost_price?: number | null;
  stock: number;
  reorder_level?: number | null;
  rack_location?: string | null;
  gst_rate?: number | null;
  hsn_code?: string | null;
  is_active?: boolean;
  category_id: string;
  images: string[];
  variants?: ProductVariantOptions | null;
  sku?: string | null;
  barcode?: string | null;
  subcategory?: string | null;
  brand?: string | null;
  publication?: string | null;
  author?: string | null;
  isbn?: string | null;
  edition?: string | null;
  subject?: string | null;
  language?: string | null;
  pack_size?: string | null;
  material?: string | null;
  binding?: string | null;
  grade_level?: string | null;
  created_at: string;
  updated_at?: string;
  category?: Category;
};

export type Address = {
  id: string;
  user_id: string;
  full_name: string;
  phone: string;
  address_line: string;
  city: string;
  state: string;
  pincode: string;
};

export type OrderStatus = 'pending' | 'shipped' | 'delivered' | 'cancelled';
export type PaymentStatus = 'paid' | 'cod';

export type OrderTimelineEntry = {
  status: OrderStatus | 'confirmed';
  at: string;
  actor?: string;
  comment?: string;
};

export type Order = {
  id: string;
  user_id: string;
  status: OrderStatus;
  payment_status: PaymentStatus;
  total_amount: number;
  created_at: string;
  address_id: string;
  address?: Address;
  order_items?: OrderItem[];
  customer_email?: string | null;
  cancellation_comment?: string | null;
  cancelled_by?: 'admin' | 'customer' | null;
  cancelled_at?: string | null;
  courier_partner?: string | null;
  tracking_number?: string | null;
  tracking_url?: string | null;
  estimated_delivery?: string | null;
  admin_notes?: string | null;
  status_history?: OrderTimelineEntry[];
};

export type OrderItem = {
  id: string;
  order_id: string;
  product_id: string;
  quantity: number;
  price: number;
  product?: Product;
};
