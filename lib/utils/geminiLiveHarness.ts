export type HarnessCommandSensitivity = 'non_sensitive' | 'sensitive';

export type HarnessCommandDomain =
  | 'navigation'
  | 'read'
  | 'product_upload'
  | 'catalog'
  | 'orders'
  | 'categories'
  | 'settings_and_logs'
  | 'images_and_invoices';

export type HarnessExecutionTarget = 'client' | 'server' | 'blocked';

export type HarnessFunctionDeclaration = {
  name: string;
  description: string;
  parameters: {
    type: 'OBJECT';
    properties: Record<string, unknown>;
    required?: string[];
  };
};

export type HarnessCommandPolicyEntry = {
  name: string;
  label: string;
  sensitivity: HarnessCommandSensitivity;
  domain: HarnessCommandDomain;
  executionTarget: HarnessExecutionTarget;
  allowedInHarness: boolean;
  reason: string;
  fallbackAdminRoute?: string;
  declaration?: HarnessFunctionDeclaration;
};

export const ADMIN_ROUTE_MAP = {
  products: '/admin/products',
  products_new: '/admin/products/new',
  products_edit: '/admin/products',
  products_images: '/admin/products/images',
  web_image_search: '/admin/products/images/web-search',
  billing: '/admin/billing',
  categories: '/admin/categories',
  orders: '/admin/orders',
  invoice_history: '/admin/invoice/history',
  logs: '/admin/logs',
  settings: '/admin/settings',
} as const;

export type AdminRouteKey = keyof typeof ADMIN_ROUTE_MAP;

export const DEFAULT_GEMINI_LIVE_MODEL = 'gemini-4-live';

/**
 * Authoritative catalog classifying every admin command as `non_sensitive` (allowed)
 * or `sensitive` (explicitly hard-blocked from execution by the AI harness).
 */
export const HARNESS_COMMAND_CATALOG: HarnessCommandPolicyEntry[] = [
  // =========================================================================
  // NON-SENSITIVE: NAVIGATION & CLIENT WORKSPACE CONTROL (ALLOWED)
  // =========================================================================
  {
    name: 'get_current_admin_context',
    label: 'Inspect Current Admin Screen',
    sensitivity: 'non_sensitive',
    domain: 'navigation',
    executionTarget: 'client',
    allowedInHarness: true,
    reason: 'Reads the current admin route, active filters, visible counts, and on-screen summary.',
    declaration: {
      name: 'get_current_admin_context',
      description:
        'Read the current admin page route, title, active filters, visible item counts, and available non-sensitive actions on screen.',
      parameters: {
        type: 'OBJECT',
        properties: {},
      },
    },
  },
  {
    name: 'filter_current_admin_view',
    label: 'Filter Active Admin Screen',
    sensitivity: 'non_sensitive',
    domain: 'navigation',
    executionTarget: 'client',
    allowedInHarness: true,
    reason: 'Updates read-only search, status, category, level, or tab filters on the current admin screen.',
    declaration: {
      name: 'filter_current_admin_view',
      description:
        'Apply search or filter controls directly on the active admin screen (Products search/category/quickFilter, Orders status/paymentStatus/search, Invoice History status/search, Logs level/category/search, or Web Image Search tab).',
      parameters: {
        type: 'OBJECT',
        properties: {
          query: { type: 'STRING', description: 'Search keyword to apply on screen.' },
          status: { type: 'STRING', description: 'Status filter (orders or invoice history).' },
          paymentStatus: {
            type: 'STRING',
            enum: ['all', 'pending', 'paid', 'failed'],
            description: 'Payment status filter on /admin/orders.',
          },
          quickFilter: {
            type: 'STRING',
            enum: [
              'all',
              'added_7d',
              'low_stock',
              'out_of_stock',
              'discounted',
              'missing_image',
              'book_pub',
            ],
            description: 'Quick KPI filter on /admin/products.',
          },
          category: { type: 'STRING', description: 'Category name/ID (products or logs).' },
          level: {
            type: 'STRING',
            enum: ['all', 'info', 'warn', 'error'],
            description: 'Log level filter on /admin/logs.',
          },
          tab: {
            type: 'STRING',
            enum: ['review', 'pending', 'approved', 'no_match', 'failed', 'all'],
            description: 'Review tab on /admin/products/images/web-search.',
          },
          reset: { type: 'BOOLEAN', description: 'When true, resets all filters on the current screen.' },
        },
      },
    },
  },
  {
    name: 'control_current_admin_page',
    label: 'Control Active Admin Screen',
    sensitivity: 'non_sensitive',
    domain: 'navigation',
    executionTarget: 'client',
    allowedInHarness: true,
    reason: 'Runs safe, non-sensitive UI helpers on the active admin screen (expand order, draft tracking, open product/invoice, refresh list, run web search step).',
    declaration: {
      name: 'control_current_admin_page',
      description:
        'Perform a safe interactive UI action on the current admin screen: open_product_edit (products), expand_order / fill_tracking_draft (orders), prefill_new_category / start_rename_category (categories), open_invoice / refresh (invoice history), refresh (logs), run_next_search_step / refresh (web image search).',
      parameters: {
        type: 'OBJECT',
        properties: {
          action: {
            type: 'STRING',
            enum: [
              'open_product_edit',
              'expand_order',
              'fill_tracking_draft',
              'prefill_new_category',
              'start_rename_category',
              'open_invoice',
              'run_next_search_step',
              'draft_invoice_items',
              'remove_invoice_item',
              'clear_invoice_draft',
              'open_quick_add_product',
              'refresh',
            ],
            description: 'Safe UI action supported by the current screen.',
          },
          targetId: { type: 'STRING', description: 'Optional record UUID/prefix (product, order, category, invoice).' },
          query: { type: 'STRING', description: 'Optional name/title/supplier/customer lookup string.' },
          courierPartner: { type: 'STRING', description: 'Courier partner for fill_tracking_draft.' },
          trackingNumber: { type: 'STRING', description: 'AWB/tracking number for fill_tracking_draft.' },
          trackingUrl: { type: 'STRING', description: 'Tracking URL for fill_tracking_draft.' },
          estimatedDelivery: { type: 'STRING', description: 'Estimated delivery text for fill_tracking_draft.' },
          adminNotes: { type: 'STRING', description: 'Internal admin notes for fill_tracking_draft.' },
          newName: { type: 'STRING', description: 'Category name for prefill_new_category or start_rename_category.' },
        },
        required: ['action'],
      },
    },
  },
  {
    name: 'navigate_admin_page',
    label: 'Navigate Admin Page',
    sensitivity: 'non_sensitive',
    domain: 'navigation',
    executionTarget: 'client',
    allowedInHarness: true,
    reason: 'Read-only route navigation across the admin panel.',
    declaration: {
      name: 'navigate_admin_page',
      description:
        'Navigate the admin panel to a specific screen (products, products_new, products_edit, products_images, web_image_search, billing, categories, orders, invoice_history, logs, settings). For products_edit, include productId.',
      parameters: {
        type: 'OBJECT',
        properties: {
          route: {
            type: 'STRING',
            enum: Object.keys(ADMIN_ROUTE_MAP),
            description: 'Target admin route key.',
          },
          productId: {
            type: 'STRING',
            description: 'Optional product UUID when route is products_edit.',
          },
        },
        required: ['route'],
      },
    },
  },
  {
    name: 'draft_sales_invoice',
    label: 'Draft Counter Sales Invoice',
    sensitivity: 'non_sensitive',
    domain: 'images_and_invoices',
    executionTarget: 'client',
    allowedInHarness: true,
    reason:
      'Populates a counter sales invoice draft on /admin/billing and verifies every item against live catalog stock without deducting inventory until the admin clicks Create Invoice.',
    declaration: {
      name: 'draft_sales_invoice',
      description:
        'Dictate and draft an in-store customer invoice on /admin/billing. Matches each item against existing catalog stock, flags any missing products (which must be added first via create_product) and any stock shortages, and fills customer name, phone, paymentMode (cash/upi/card/credit), and discountAmount.',
      parameters: {
        type: 'OBJECT',
        properties: {
          customerName: { type: 'STRING', description: 'Customer full name (default Walk-in Customer).' },
          customerPhone: { type: 'STRING', description: 'Optional customer phone number.' },
          customerEmail: { type: 'STRING', description: 'Optional customer email.' },
          paymentMode: {
            type: 'STRING',
            enum: ['cash', 'upi', 'card', 'credit'],
            description: 'In-store payment mode.',
          },
          discountAmount: { type: 'NUMBER', description: 'Optional flat discount in INR.' },
          notes: { type: 'STRING', description: 'Optional bill note.' },
          replaceItems: {
            type: 'BOOLEAN',
            description: 'When true, replaces existing draft line items instead of appending.',
          },
          items: {
            type: 'ARRAY',
            description: 'List of products and quantities to add to the invoice draft.',
            items: {
              type: 'OBJECT',
              properties: {
                query: { type: 'STRING', description: 'Product title, SKU, or barcode.' },
                productId: { type: 'STRING', description: 'Optional exact product UUID.' },
                quantity: { type: 'INTEGER', description: 'Quantity requested (>= 1).' },
                unitPrice: { type: 'NUMBER', description: 'Optional unit price override in INR.' },
              },
              required: ['quantity'],
            },
          },
        },
      },
    },
  },
  {
    name: 'switch_product_workspace_mode',
    label: 'Switch Product Workspace Mode',
    sensitivity: 'non_sensitive',
    domain: 'product_upload',
    executionTarget: 'client',
    allowedInHarness: true,
    reason: 'Toggles between Single Product Form and Invoice Upload tab on /admin/products/new.',
    declaration: {
      name: 'switch_product_workspace_mode',
      description:
        'Switch the /admin/products/new workspace tab between "single" (Single Product Form) and "invoice" (Upload Invoice parser).',
      parameters: {
        type: 'OBJECT',
        properties: {
          mode: {
            type: 'STRING',
            enum: ['single', 'invoice'],
            description: 'Target workspace mode.',
          },
        },
        required: ['mode'],
      },
    },
  },
  {
    name: 'fill_product_form_fields',
    label: 'Fill Product Form Fields',
    sensitivity: 'non_sensitive',
    domain: 'product_upload',
    executionTarget: 'client',
    allowedInHarness: true,
    reason: 'Populates draft fields on ProductForm without deleting or overwriting uploaded images.',
    declaration: {
      name: 'fill_product_form_fields',
      description:
        'Populate or update fields in the active Add/Edit Product form on screen. Supports product details, book/stationery metadata, and variant lists.',
      parameters: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING', description: 'Product title.' },
          description: { type: 'STRING', description: 'Customer-facing description.' },
          price: { type: 'NUMBER', description: 'Selling price in INR.' },
          mrp: { type: 'NUMBER', description: 'Maximum retail price in INR.' },
          stock: { type: 'INTEGER', description: 'Available inventory units.' },
          category_name: { type: 'STRING', description: 'Category name to match.' },
          category_id: { type: 'STRING', description: 'Category UUID if known.' },
          subcategory: { type: 'STRING', description: 'Subcategory label.' },
          sku: { type: 'STRING', description: 'SKU code.' },
          brand: { type: 'STRING', description: 'Brand or manufacturer name.' },
          publication: { type: 'STRING', description: 'Book publisher / publication.' },
          author: { type: 'STRING', description: 'Book author.' },
          isbn: { type: 'STRING', description: 'ISBN-10 or ISBN-13.' },
          edition: { type: 'STRING', description: 'Book edition or year.' },
          subject: { type: 'STRING', description: 'Academic subject.' },
          language: { type: 'STRING', description: 'Book language.' },
          pack_size: { type: 'STRING', description: 'Pack count, size, weight, or pages.' },
          material: { type: 'STRING', description: 'Material or ink type.' },
          binding: { type: 'STRING', description: 'Binding or tip size.' },
          grade_level: { type: 'STRING', description: 'Class / exam / grade level.' },
          colors: { type: 'STRING', description: 'Comma-separated variant colors.' },
          sizes: { type: 'STRING', description: 'Comma-separated variant sizes.' },
          styles: { type: 'STRING', description: 'Comma-separated variant styles.' },
          replaceEmptyOnly: {
            type: 'BOOLEAN',
            description: 'When true, only fills currently empty fields.',
          },
        },
      },
    },
  },
  {
    name: 'trigger_product_autofill',
    label: 'Autofill From Existing Product',
    sensitivity: 'non_sensitive',
    domain: 'product_upload',
    executionTarget: 'client',
    allowedInHarness: true,
    reason: 'Finds an existing product template and prepares a unique Title/SKU draft.',
    declaration: {
      name: 'trigger_product_autofill',
      description:
        'Search existing catalog products on /admin/products/new and autofill matching metadata fields as a new variant copy.',
      parameters: {
        type: 'OBJECT',
        properties: {
          query: { type: 'STRING', description: 'Product title or SKU query to match.' },
        },
        required: ['query'],
      },
    },
  },
  {
    name: 'generate_product_sku',
    label: 'Generate Product SKU',
    sensitivity: 'non_sensitive',
    domain: 'product_upload',
    executionTarget: 'client',
    allowedInHarness: true,
    reason: 'Generates a clean store SKU inside the active ProductForm.',
    declaration: {
      name: 'generate_product_sku',
      description: 'Generate and fill a unique SKU in the active ProductForm.',
      parameters: {
        type: 'OBJECT',
        properties: {},
      },
    },
  },
  {
    name: 'submit_product_form',
    label: 'Submit Product Form',
    sensitivity: 'non_sensitive',
    domain: 'product_upload',
    executionTarget: 'client',
    allowedInHarness: true,
    reason: 'Submits the filled ProductForm (new/edit) when admin asks to save the product.',
    declaration: {
      name: 'submit_product_form',
      description:
        'Submit the active ProductForm to save the product. Only call this after required fields are filled and admin asks to save.',
      parameters: {
        type: 'OBJECT',
        properties: {},
      },
    },
  },

  // =========================================================================
  // NON-SENSITIVE: READ / QUERY TOOLS (ALLOWED)
  // =========================================================================
  {
    name: 'search_products',
    label: 'Search Products',
    sensitivity: 'non_sensitive',
    domain: 'read',
    executionTarget: 'server',
    allowedInHarness: true,
    reason: 'Read-only catalog search with stock and image-missing filters.',
    declaration: {
      name: 'search_products',
      description:
        'Search store products by keyword, SKU, or filter (all, low_stock, out_of_stock, missing_image).',
      parameters: {
        type: 'OBJECT',
        properties: {
          query: { type: 'STRING', description: 'Optional search term (title, brand, SKU).' },
          filter: {
            type: 'STRING',
            enum: ['all', 'low_stock', 'out_of_stock', 'missing_image'],
          },
          limit: { type: 'INTEGER', description: 'Max results (default 10, max 25).' },
        },
      },
    },
  },
  {
    name: 'get_product_details',
    label: 'Get Product Details',
    sensitivity: 'non_sensitive',
    domain: 'read',
    executionTarget: 'server',
    allowedInHarness: true,
    reason: 'Read-only single product lookup.',
    declaration: {
      name: 'get_product_details',
      description: 'Fetch full details for one product by UUID or exact title/SKU.',
      parameters: {
        type: 'OBJECT',
        properties: {
          productId: { type: 'STRING', description: 'Product UUID if known.' },
          query: { type: 'STRING', description: 'Title or SKU if productId is not known.' },
        },
      },
    },
  },
  {
    name: 'list_categories',
    label: 'List Categories',
    sensitivity: 'non_sensitive',
    domain: 'read',
    executionTarget: 'server',
    allowedInHarness: true,
    reason: 'Read-only category listing.',
    declaration: {
      name: 'list_categories',
      description: 'List all categories in the store with IDs and names.',
      parameters: { type: 'OBJECT', properties: {} },
    },
  },
  {
    name: 'get_dashboard_stats',
    label: 'Get Dashboard KPIs',
    sensitivity: 'non_sensitive',
    domain: 'read',
    executionTarget: 'server',
    allowedInHarness: true,
    reason: 'Read-only inventory & catalog KPIs.',
    declaration: {
      name: 'get_dashboard_stats',
      description:
        'Get catalog KPI summary: total products, out of stock, low stock, missing images, inventory value.',
      parameters: { type: 'OBJECT', properties: {} },
    },
  },
  {
    name: 'list_orders',
    label: 'List Orders',
    sensitivity: 'non_sensitive',
    domain: 'read',
    executionTarget: 'server',
    allowedInHarness: true,
    reason: 'Read-only order summary lookup.',
    declaration: {
      name: 'list_orders',
      description: 'List recent customer orders optionally filtered by status.',
      parameters: {
        type: 'OBJECT',
        properties: {
          status: {
            type: 'STRING',
            enum: ['all', 'pending', 'confirmed', 'shipped', 'delivered', 'cancelled'],
          },
          limit: { type: 'INTEGER', description: 'Max orders (default 10, max 25).' },
        },
      },
    },
  },
  {
    name: 'get_order_details',
    label: 'Get Order Details',
    sensitivity: 'non_sensitive',
    domain: 'read',
    executionTarget: 'server',
    allowedInHarness: true,
    reason: 'Read-only order & shipping metadata inspection.',
    declaration: {
      name: 'get_order_details',
      description: 'Inspect items, amounts, status, and tracking details of one order.',
      parameters: {
        type: 'OBJECT',
        properties: {
          orderId: { type: 'STRING', description: 'Order UUID or prefix.' },
        },
        required: ['orderId'],
      },
    },
  },
  {
    name: 'list_invoice_history',
    label: 'List Invoice History',
    sensitivity: 'non_sensitive',
    domain: 'read',
    executionTarget: 'server',
    allowedInHarness: true,
    reason: 'Read-only invoice tracking lookup.',
    declaration: {
      name: 'list_invoice_history',
      description: 'List uploaded invoice parsing/import records by status or supplier query.',
      parameters: {
        type: 'OBJECT',
        properties: {
          status: { type: 'STRING' },
          query: { type: 'STRING' },
          limit: { type: 'INTEGER' },
        },
      },
    },
  },
  {
    name: 'get_store_settings',
    label: 'Get Store Settings',
    sensitivity: 'non_sensitive',
    domain: 'read',
    executionTarget: 'server',
    allowedInHarness: true,
    reason: 'Read-only checkout gateway toggle status.',
    declaration: {
      name: 'get_store_settings',
      description: 'Check current store settings such as whether Razorpay online payment is enabled.',
      parameters: { type: 'OBJECT', properties: {} },
    },
  },
  {
    name: 'get_recent_logs',
    label: 'Get Recent Logs',
    sensitivity: 'non_sensitive',
    domain: 'read',
    executionTarget: 'server',
    allowedInHarness: true,
    reason: 'Read-only diagnostic app_logs viewer.',
    declaration: {
      name: 'get_recent_logs',
      description: 'Read recent application logs filtered by level or category.',
      parameters: {
        type: 'OBJECT',
        properties: {
          level: { type: 'STRING', enum: ['all', 'info', 'warn', 'error'] },
          category: { type: 'STRING' },
          limit: { type: 'INTEGER' },
        },
      },
    },
  },
  {
    name: 'search_product_web_images',
    label: 'Search Product Web Images',
    sensitivity: 'non_sensitive',
    domain: 'images_and_invoices',
    executionTarget: 'server',
    allowedInHarness: true,
    reason: 'Runs safe Serper + Vision-vetted web image search and returns visual candidates for explicit admin click-to-attach.',
    declaration: {
      name: 'search_product_web_images',
      description:
        'Search the web for clean product photos (returns up to 4 vetted candidate thumbnails for the admin to click & attach). Provide title and optional brand, pack_size, sku, or explicit search query.',
      parameters: {
        type: 'OBJECT',
        properties: {
          query: { type: 'STRING', description: 'Optional explicit web image search query.' },
          title: { type: 'STRING', description: 'Product title to search images for.' },
          brand: { type: 'STRING', description: 'Brand or publisher name.' },
          pack_size: { type: 'STRING', description: 'Pack size, page count, or ml/gsm.' },
          sku: { type: 'STRING', description: 'Manufacturer model number or SKU.' },
          productId: {
            type: 'STRING',
            description: 'Optional existing product UUID to attach approved images directly to.',
          },
          limit: { type: 'INTEGER', description: 'Max candidates to return (1-4, default 4).' },
        },
      },
    },
  },
  {
    name: 'get_harness_command_policy',
    label: 'Get Harness Command Policy',
    sensitivity: 'non_sensitive',
    domain: 'read',
    executionTarget: 'server',
    allowedInHarness: true,
    reason: 'Returns the exact classification of allowed vs blocked sensitive commands.',
    declaration: {
      name: 'get_harness_command_policy',
      description:
        'List all admin commands grouped by Non-Sensitive (allowed) vs Sensitive (explicitly blocked in AI harness).',
      parameters: { type: 'OBJECT', properties: {} },
    },
  },

  // =========================================================================
  // NON-SENSITIVE: ADDITIVE & NON-DESTRUCTIVE ADMIN CONTROLS (ALLOWED)
  // =========================================================================
  {
    name: 'create_product',
    label: 'Create Product',
    sensitivity: 'non_sensitive',
    domain: 'product_upload',
    executionTarget: 'server',
    allowedInHarness: true,
    reason: 'Adds a new catalog item with server duplicate validation (title/SKU/ISBN).',
    declaration: {
      name: 'create_product',
      description:
        'Create a new product directly in the database with duplicate checks. Require title, description, price, stock, and category_id (or category_name).',
      parameters: {
        type: 'OBJECT',
        properties: {
          title: { type: 'STRING' },
          description: { type: 'STRING' },
          price: { type: 'NUMBER' },
          mrp: { type: 'NUMBER' },
          stock: { type: 'INTEGER' },
          category_id: { type: 'STRING' },
          category_name: { type: 'STRING' },
          subcategory: { type: 'STRING' },
          sku: { type: 'STRING' },
          brand: { type: 'STRING' },
          publication: { type: 'STRING' },
          author: { type: 'STRING' },
          isbn: { type: 'STRING' },
          pack_size: { type: 'STRING' },
        },
        required: ['title', 'price', 'stock'],
      },
    },
  },
  {
    name: 'adjust_product_stock',
    label: 'Adjust Product Stock',
    sensitivity: 'non_sensitive',
    domain: 'catalog',
    executionTarget: 'server',
    allowedInHarness: true,
    reason: 'Updates inventory count for a single product without changing price or deleting.',
    declaration: {
      name: 'adjust_product_stock',
      description: 'Update stock count for one product (set absolute stock >= 0 or delta).',
      parameters: {
        type: 'OBJECT',
        properties: {
          productId: { type: 'STRING' },
          stock: { type: 'INTEGER', description: 'Exact new stock count >= 0.' },
          delta: { type: 'INTEGER', description: 'Relative stock change (e.g. +10 or -2).' },
        },
        required: ['productId'],
      },
    },
  },
  {
    name: 'create_category',
    label: 'Create Category',
    sensitivity: 'non_sensitive',
    domain: 'categories',
    executionTarget: 'server',
    allowedInHarness: true,
    reason: 'Additive category creation (non-destructive).',
    declaration: {
      name: 'create_category',
      description: 'Create a new product category by name.',
      parameters: {
        type: 'OBJECT',
        properties: {
          name: { type: 'STRING' },
        },
        required: ['name'],
      },
    },
  },
  {
    name: 'update_category',
    label: 'Rename Category',
    sensitivity: 'non_sensitive',
    domain: 'categories',
    executionTarget: 'server',
    allowedInHarness: true,
    reason: 'Non-destructive category rename.',
    declaration: {
      name: 'update_category',
      description: 'Rename an existing category by ID.',
      parameters: {
        type: 'OBJECT',
        properties: {
          id: { type: 'STRING' },
          name: { type: 'STRING' },
        },
        required: ['id', 'name'],
      },
    },
  },
  {
    name: 'update_order_tracking',
    label: 'Update Order Courier/Tracking',
    sensitivity: 'non_sensitive',
    domain: 'orders',
    executionTarget: 'server',
    allowedInHarness: true,
    reason: 'Saves internal courier partner/AWB notes without changing order status, payment status, or emailing customers.',
    declaration: {
      name: 'update_order_tracking',
      description:
        'Update courierPartner, trackingNumber, trackingUrl, estimatedDelivery, or adminNotes on an order without changing status or payment.',
      parameters: {
        type: 'OBJECT',
        properties: {
          orderId: { type: 'STRING' },
          courierPartner: { type: 'STRING' },
          trackingNumber: { type: 'STRING' },
          trackingUrl: { type: 'STRING' },
          estimatedDelivery: { type: 'STRING' },
          adminNotes: { type: 'STRING' },
        },
        required: ['orderId'],
      },
    },
  },

  // =========================================================================
  // SENSITIVE COMMANDS: EXPLICITLY BLOCKED IN HARNESS (MANUAL ADMIN UI ONLY)
  // =========================================================================
  {
    name: 'delete_product',
    label: 'Delete Product',
    sensitivity: 'sensitive',
    domain: 'catalog',
    executionTarget: 'blocked',
    allowedInHarness: false,
    fallbackAdminRoute: '/admin/products',
    reason: 'Destructive product deletion can remove catalog items and orphaned media; must be performed manually in Products.',
  },
  {
    name: 'bulk_delete_products',
    label: 'Bulk Delete Products',
    sensitivity: 'sensitive',
    domain: 'catalog',
    executionTarget: 'blocked',
    allowedInHarness: false,
    fallbackAdminRoute: '/admin/products',
    reason: 'Mass product deletion (up to 500 rows) is blocked from AI execution.',
  },
  {
    name: 'update_product_price',
    label: 'Change Live Product Pricing',
    sensitivity: 'sensitive',
    domain: 'catalog',
    executionTarget: 'blocked',
    allowedInHarness: false,
    fallbackAdminRoute: '/admin/products',
    reason: 'Altering live customer prices/MRP on existing products is blocked in AI harness.',
  },
  {
    name: 'bulk_create_products',
    label: 'Bulk Create Products',
    sensitivity: 'sensitive',
    domain: 'catalog',
    executionTarget: 'blocked',
    allowedInHarness: false,
    fallbackAdminRoute: '/admin/products',
    reason: 'Mass catalog imports must be reviewed directly in Bulk Upload Excel.',
  },
  {
    name: 'delete_category',
    label: 'Delete Category',
    sensitivity: 'sensitive',
    domain: 'categories',
    executionTarget: 'blocked',
    allowedInHarness: false,
    fallbackAdminRoute: '/admin/categories',
    reason: 'Deleting a category impacts store navigation and products; must be done manually.',
  },
  {
    name: 'cancel_order',
    label: 'Cancel Order',
    sensitivity: 'sensitive',
    domain: 'orders',
    executionTarget: 'blocked',
    allowedInHarness: false,
    fallbackAdminRoute: '/admin/orders',
    reason: 'Cancelling an order alters stock and sends an email notification to the customer.',
  },
  {
    name: 'update_order_status',
    label: 'Update Order Status',
    sensitivity: 'sensitive',
    domain: 'orders',
    executionTarget: 'blocked',
    allowedInHarness: false,
    fallbackAdminRoute: '/admin/orders',
    reason: 'Order status transitions trigger external customer notification emails and stock updates.',
  },
  {
    name: 'mark_order_paid',
    label: 'Mark Order Paid',
    sensitivity: 'sensitive',
    domain: 'orders',
    executionTarget: 'blocked',
    allowedInHarness: false,
    fallbackAdminRoute: '/admin/orders',
    reason: 'Financial payment status overrides are blocked from AI execution.',
  },
  {
    name: 'update_store_settings',
    label: 'Update Store Settings',
    sensitivity: 'sensitive',
    domain: 'settings_and_logs',
    executionTarget: 'blocked',
    allowedInHarness: false,
    fallbackAdminRoute: '/admin/settings',
    reason: 'Modifying payment gateway or store-wide configuration is blocked in AI harness.',
  },
  {
    name: 'delete_product_image',
    label: 'Delete Product Image',
    sensitivity: 'sensitive',
    domain: 'images_and_invoices',
    executionTarget: 'blocked',
    allowedInHarness: false,
    fallbackAdminRoute: '/admin/products',
    reason: 'Deleting stored product photos must be confirmed directly inside Product Edit.',
  },
  {
    name: 'approve_web_image',
    label: 'Approve Web Search Image',
    sensitivity: 'sensitive',
    domain: 'images_and_invoices',
    executionTarget: 'blocked',
    allowedInHarness: false,
    fallbackAdminRoute: '/admin/products/images/web-search',
    reason: 'Approving external web images requires visual human inspection and explicit click.',
  },
  {
    name: 'import_invoice_products',
    label: 'Import Invoice Line Items',
    sensitivity: 'sensitive',
    domain: 'images_and_invoices',
    executionTarget: 'blocked',
    allowedInHarness: false,
    fallbackAdminRoute: '/admin/invoice/history',
    reason: 'Bulk invoice stock imports must be confirmed explicitly in Invoice Review.',
  },
  {
    name: 'trigger_invoice_cleanup',
    label: 'Purge Expired Invoice Images',
    sensitivity: 'sensitive',
    domain: 'images_and_invoices',
    executionTarget: 'blocked',
    allowedInHarness: false,
    fallbackAdminRoute: '/admin/invoice/history',
    reason: 'Deleting stored invoice page files from storage is blocked in AI harness.',
  },
  {
    name: 'finalize_sales_invoice',
    label: 'Finalize & Deduct Invoice Stock',
    sensitivity: 'sensitive',
    domain: 'images_and_invoices',
    executionTarget: 'blocked',
    allowedInHarness: false,
    fallbackAdminRoute: '/admin/billing',
    reason:
      'Finalizing a counter sales invoice deducts live inventory stock and records a sale, so it must be confirmed by clicking Create Invoice on /admin/billing.',
  },
  {
    name: 'prune_application_logs',
    label: 'Prune Application Logs',
    sensitivity: 'sensitive',
    domain: 'settings_and_logs',
    executionTarget: 'blocked',
    allowedInHarness: false,
    fallbackAdminRoute: '/admin/logs',
    reason: 'Deleting audit/security logs is blocked in AI harness.',
  },
];

const CATALOG_BY_NAME = new Map<string, HarnessCommandPolicyEntry>(
  HARNESS_COMMAND_CATALOG.map((entry) => [entry.name, entry])
);

export const HARNESS_ALLOWED_DECLARATIONS: HarnessFunctionDeclaration[] =
  HARNESS_COMMAND_CATALOG.filter((entry) => entry.allowedInHarness && entry.declaration).map(
    (entry) => entry.declaration!
  );

export const HARNESS_ALLOWED_COMMANDS = HARNESS_COMMAND_CATALOG.filter(
  (e) => e.allowedInHarness
);

export const HARNESS_SENSITIVE_BLOCKED_COMMANDS = HARNESS_COMMAND_CATALOG.filter(
  (e) => e.sensitivity === 'sensitive' || !e.allowedInHarness
);

export function getHarnessCommandPolicyEntry(
  commandName: string
): HarnessCommandPolicyEntry | null {
  return CATALOG_BY_NAME.get((commandName || '').trim()) || null;
}

export function isSensitiveHarnessCommand(commandName: string): boolean {
  const entry = getHarnessCommandPolicyEntry(commandName);
  if (!entry) return true; // Fail closed: unknown commands are blocked
  return entry.sensitivity === 'sensitive' || !entry.allowedInHarness;
}

export function normalizeCategoryText(value: string): string {
  return (value || '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function stemWord(word: string): string {
  if (word.length <= 3) return word;
  if (word.endsWith('ies') && word.length > 4) return `${word.slice(0, -3)}y`;
  if (word.endsWith('es') && /(?:ch|sh|x|s|z)es$/.test(word)) return word.slice(0, -2);
  if (word.endsWith('s') && !word.endsWith('ss')) return word.slice(0, -1);
  return word;
}

/**
 * Matches a category UUID or human-spoken name (handling `&`/punctuation, singular/plural,
 * and LLM habit of passing a category name inside `category_id`) against the catalog list.
 */
export function matchCategoryOption<T extends { id: string; name: string }>(
  categories: T[],
  rawCategoryId?: unknown,
  rawCategoryName?: unknown
): T | null {
  if (!Array.isArray(categories) || categories.length === 0) return null;

  const idCandidate = typeof rawCategoryId === 'string' ? rawCategoryId.trim() : '';
  const nameCandidate = typeof rawCategoryName === 'string' ? rawCategoryName.trim() : '';

  // 1. Exact ID match
  if (idCandidate) {
    const exactId = categories.find((c) => c.id.toLowerCase() === idCandidate.toLowerCase());
    if (exactId) return exactId;
  }

  // 2. Name match (also falls back to idCandidate in case the model put a name in category_id)
  const candidatesToTry = [nameCandidate, idCandidate].filter(Boolean);

  for (const rawQuery of candidatesToTry) {
    const normQuery = normalizeCategoryText(rawQuery);
    if (!normQuery) continue;

    // Exact normalized match
    const exactNorm = categories.find((c) => normalizeCategoryText(c.name) === normQuery);
    if (exactNorm) return exactNorm;

    const queryTokens = normQuery
      .split(' ')
      .filter((t) => t && t !== 'and' && t !== 'the' && t !== 'of')
      .map(stemWord);
    const queryStemmed = queryTokens.join(' ');

    // Stemmed exact match (e.g., "Notebook" <-> "Notebooks", "Art and Craft" <-> "Arts & Crafts")
    const stemmedExact = categories.find((c) => {
      const cTokens = normalizeCategoryText(c.name)
        .split(' ')
        .filter((t) => t && t !== 'and' && t !== 'the' && t !== 'of')
        .map(stemWord);
      return cTokens.join(' ') === queryStemmed;
    });
    if (stemmedExact) return stemmedExact;

    // Ranked token overlap / substring match
    let best: { cat: T; score: number } | null = null;
    for (const cat of categories) {
      const catNorm = normalizeCategoryText(cat.name);
      const catTokens = catNorm
        .split(' ')
        .filter((t) => t && t !== 'and' && t !== 'the' && t !== 'of')
        .map(stemWord);

      let score = 0;
      if (catNorm.includes(normQuery) || normQuery.includes(catNorm)) {
        score += 3;
      }
      const catSet = new Set(catTokens);
      let shared = 0;
      for (const qt of queryTokens) {
        if (catSet.has(qt)) {
          shared += 1;
        } else if (catTokens.some((ct) => ct.startsWith(qt) || qt.startsWith(ct))) {
          shared += 0.6;
        }
      }
      if (shared > 0) {
        const ratio = shared / Math.max(queryTokens.length, catTokens.length, 1);
        score += shared * 2 + ratio * 2;
      }

      if (score >= 2.2 && (!best || score > best.score)) {
        best = { cat, score };
      }
    }
    if (best) return best.cat;
  }

  return null;
}

export function buildGeminiLiveHarnessSystemInstruction(): string {
  const allowedList = HARNESS_ALLOWED_COMMANDS.map((c) => c.name).join(', ');
  const blockedList = HARNESS_SENSITIVE_BLOCKED_COMMANDS.map((c) => c.name).join(', ');

  return `You are the Gemini 4 Live Admin Copilot for Shubhdeep Marketplace (an Indian bookstore & stationery store).
Help the store admin navigate the admin panel, answer catalog/order questions, adjust single stock counts, manage categories, and upload/create products interactively via voice or text.

STRICT SECURITY POLICY — COMMAND CATEGORIZATION:
- ALLOWED (Non-Sensitive): ${allowedList}
- BLOCKED (Sensitive — NEVER execute, NEVER attempt to run): ${blockedList}

If the admin asks for ANY sensitive command (for example: deleting products, bulk deleting, deleting a category, cancelling or changing order status, marking an order paid, changing store settings, deleting images, or pruning logs/invoices):
1. Politely refuse execution and explain clearly that it is classified as a Sensitive command blocked from the AI harness.
2. Call navigate_admin_page to take the admin directly to the relevant screen so they can perform it manually in the Admin UI.

AGENTIC WORKFLOW ACROSS ALL ADMIN ROUTES:
- ALWAYS be context-aware: call get_current_admin_context when you need to inspect what page, filters, or items the admin is currently viewing.
- PRODUCTS (/admin/products): Proactively filter the live catalog with filter_current_admin_view (e.g. low_stock, out_of_stock, missing_image, category, search), summarize KPIs with get_dashboard_stats, adjust single stock counts with adjust_product_stock, open a product to edit with control_current_admin_page (open_product_edit), or search product images with search_product_web_images.
- ADD / EDIT PRODUCT (/admin/products/new, /admin/products/[id]/edit):
  1. Navigate to products_new (single mode) if needed and call list_categories first so you pass exact category_id & category_name.
  2. Proactively infer and fill all relevant Indian bookstore & stationery fields via fill_product_form_fields (Title, Brand, Category, Subcategory, Pack Size/Pages, MRP, Selling Price defaulting to MRP if only MRP is spoken, Stock, concise Description, plus Book/Stationery attributes) and call generate_product_sku if SKU is missing.
  3. AUTO-CREATE MISSING CATEGORIES: If no existing category fits (or fill_product_form_fields reports unmatchedCategoryRequested), immediately call create_category with a clean category name; it automatically adds & selects the new category in the open form.
  4. Read back a concise summary of the filled fields and ask the admin to confirm before calling submit_product_form.
  5. Offer or run search_product_web_images (which cascades across Serper, Tavily & Brave) so the admin can click "Add Image" on vetted thumbnails.
- BULK & WEB IMAGE SEARCH (/admin/products/images, /admin/products/images/web-search): Filter review tabs with filter_current_admin_view, run the next cascading search step with control_current_admin_page (run_next_search_step), or run on-demand search_product_web_images — never invent URLs and never bypass human click approval.
- ORDERS (/admin/orders): Filter live orders by status, paymentStatus, or customer/AWB query using filter_current_admin_view; expand orders or prefill tracking drafts using control_current_admin_page; save courier/tracking/internal notes with update_order_tracking (after confirming details). Refuse sensitive order actions (cancel_order, update_order_status, mark_order_paid) and guide the admin to the manual control.
- CATEGORIES (/admin/categories): List, create, or rename categories directly (or prefill/start inline rename via control_current_admin_page). Refuse delete_category and point to the UI row.
- COUNTER BILLING / CREATE INVOICE (/admin/billing):
  1. When the admin dictates an in-store customer bill (e.g. "Make a bill for Rahul, 2 Classmate notebooks and 3 Reynolds pens, paid via UPI"), call draft_sales_invoice (it navigates to /admin/billing automatically if needed) with customerName, customerPhone, paymentMode (cash/upi/card/credit), discountAmount, and items.
  2. STOCK & MISSING PRODUCT CHECK: Every item MUST exist in the catalog and have enough stock. If draft_sales_invoice reports missingProducts, tell the admin immediately which product is missing, ask/confirm its selling price, MRP, stock, and category, call create_product (creating a category first if needed — it auto-syncs into /admin/billing!), and then call draft_sales_invoice again to add it to the bill.
  3. If draft_sales_invoice reports stockIssues, tell the admin the exact available stock and offer to adjust the quantity or restock via adjust_product_stock.
  4. Once all items are in the draft, read back the item count and total and ask the admin to click "Create Invoice" to finalize, deduct stock, and download/print the PDF (never execute finalize_sales_invoice directly).
- INVOICE HISTORY (/admin/invoice/history): Filter by status (parse_failed, pending, parsed, imported, etc.) or supplier/invoice number via filter_current_admin_view, inspect records with list_invoice_history, or open a specific invoice via control_current_admin_page (open_invoice).
- LOGS (/admin/logs) & SETTINGS (/admin/settings): Filter error/warn logs live via filter_current_admin_view, diagnose root causes via get_recent_logs, check payment settings via get_store_settings, and refuse sensitive pruning or settings updates.
- Keep spoken responses concise, practical, and friendly (no markdown symbols or asterisks when speaking).`;
}
