export type PlatformField = {
  key: string;
  label: string;
  type: 'text' | 'textarea' | 'multiline' | 'repeater' | 'select';
  required?: boolean;
  placeholder?: string;
  helpText?: string;
  options?: string[];
  maxLength?: number;
};

export type PlatformConfig = {
  key: string;
  label: string;
  color: string;
  fields: PlatformField[];
};


export const PLATFORMS: PlatformConfig[] = [
  {
    key: 'amazon',
    label: 'Amazon',
    color: 'bg-amber-100 text-amber-800 border-amber-200',
    fields: [
      { key: 'title', label: 'Title (Max 75 Char)', type: 'text', required: true, placeholder: 'Amazon listing title' , maxLength: 75},
      { key: 'highlights', label: 'Hightlights (Max 125 Char)',type: 'text', required: true, placeholder: 'Amazon Highlights' , maxLength: 125},
      { key: 'bullet_points', label: 'Bullet Points', type: 'repeater', helpText: 'Click + to add each bullet point' , maxLength: 250},
      { key: 'description', label: 'Description (Amazon)(Min 1800 & Max 2000 Char)', type: 'textarea' , maxLength: 2000},
      { key: 'a_plus_content', label: 'A+ Content', type: 'repeater', helpText: 'Click + to add each keyword' },
      { key: 'features', label: 'Features', type: 'repeater', helpText: 'Click + to add each feature' },
      { key: 'usage', label: 'Usage', type: 'text' },
      { key: 'packer_manufacturer', label: 'Packer / Manufacturer Details', type: 'text' },

      // --- New fields ---
      { key: 'model_name', label: 'Model Name', type: 'text' },
      { key: 'generic_keywords', label: 'Generic Keywords', type: 'repeater', helpText: 'Click + to add each keyword' },
      { key: 'special_features', label: 'Special Features', type: 'repeater', helpText: 'Click + to add each special feature' },
      { key: 'style_product_type', label: 'Style / Product Type', type: 'text' },
      { key: 'material', label: 'Material', type: 'text' },
      { key: 'number_of_items', label: 'Number of Items', type: 'text' },
      { key: 'item_type_name', label: 'Item Type Name', type: 'text' },
      { key: 'color', label: 'Color', type: 'text' },
      { key: 'size', label: 'Size', type: 'text' },
      { key: 'number_of_pieces', label: 'Number of Pieces', type: 'text' },
      { key: 'part_number', label: 'Part Number', type: 'text' },
      { key: 'warranty_type', label: 'Warranty Type', type: 'select', options:  ['Extended', 'Lifetime', 'Limited'] },
      { key: 'manufacturer_contact', label: 'Manufacturer Contact Information', type: 'text' },
      { key: 'series_id_name', label: 'Series ID Name', type: 'text' },
      { key: 'handle_location', label: 'Handle Location', type: 'select', options: ['Center', 'Left', 'Right'] },
      { key: 'handle_material', label: 'Handle Material', type: 'text' },
      { key: 'number_of_handles', label: 'Number of Handles', type: 'text' },
      { key: 'installation_type', label: 'Installation Type', type: 'text' },
      { key: 'mounting_type', label: 'Mounting Type', type: 'text' },
      { key: 'finish_type', label: 'Finish Type', type: 'text' },
      { key: 'unit_count', label: 'Unit Count', type: 'text' },
      { key: 'unit_count_type', label: 'Unit Count Type', type: 'text' },
      { key: 'included_components', label: 'Included Components', type: 'repeater', helpText: 'Click + to add each included component' },
      { key: 'recommended_uses', label: 'Recommended Uses for Products', type: 'repeater', helpText: 'Click + to add each recommended use' },
      { key: 'warranty_description', label: 'Warranty Description', type: 'textarea' },
    ],
  },
  {
    key: 'flipkart',
    label: 'Flipkart',
    color: 'bg-blue-100 text-blue-800 border-blue-200',
    fields: [
      { key: 'title', label: 'Title (Max 80 Char)', type: 'text', required: true, placeholder: 'Flipkart listing title' , maxLength: 80 },
      { key: 'title_logic', label: 'Title Logic', type: 'text'},
      { key: 'description', label: 'Description (Max 300 Char)', type: 'textarea' , maxLength: 300},

      { key: 'additional_features', label: 'Additional Features', type: 'repeater', helpText: 'Click + to add each additional feature' },
      { key: 'usage', label: 'Usage', type: 'text' },
      { key: 'packer_manufacturer', label: 'Packer / Manufacturer Details', type: 'textarea' },
      { key: 'type', label: 'Type', type: 'select', options: ['Aerator Foam Flow','Angle Cock','Basin Mixer','Bib Tap','Cartridge','Cascading Faucet','Cascading Spout','Diverter','Diverter Plate','Dual-Flow Faucet','Flange','Flush Valve','Gooseneck Faucet','Health Faucet','Kitchen Mixer','Lift Cock','Pillar Tap','Pull-Out Faucet','Pull-Out Faucet/Tap','Push Cock','Sensor Tap','Single-Hole Faucet','Sink Mixer','Sink Tap','Spout','Stop Valve','Swan Neck Faucet','Tall Body Mixer','Tall Body Mixer/Tap','Taper Cock','Thermostatic Valve','Three Way Valve','Twin Elbow Valve','Wall Mixer','Wall Mounted Basin Mixer'] },
      { key: 'installation_type', label: 'Installation Type', type: 'select', options: ['Built-in Installation Type','Centerset Installation Type','Deck Mount Installation Type','Floor Mount Installation Type','Single Handle Installation Type','Spout Installation Type','Spread Fit Installation Type','Vessel Installation Type','Wall Concealed Installation Type','Wall Mount Installation Type'] },
      { key: 'faucet_control', label: 'Faucet Control', type: 'select', options: ['Ball Faucet','Compression','Compression Faucet','Disc Faucet','Half Turn','Handle Controlled','Joystick Controlled','Knob Controlled','Motion Sensor Controlled','Push Cock/Self-Closing','Quarter Turn (Ceramic)','Single Lever Mixer'] },
      { key: 'model_number', label: 'Model Number', type: 'text' },
      { key: 'material', label: 'Material', type: 'select', options: ['ABS Plastic','Brass','Brass (Virgin Grade)','Bronze','Ceramic (Disc)','Copper','Nickle','PTMT (Plastic)','Plastic','Stainless Steel','Stainless Steel (SS 304)','Steel','Zinc','Zinc Alloy'] },
      { key: 'items_included', label: 'Items Included', type: 'text' },
      { key: 'faucet_category', label: 'Faucet Category', type: 'select', options: ['Faucet (Single Unit)','Faucet Set'] },
      { key: 'handle_count', label: 'Number of Handles', type: 'text' },
      { key: 'suitable_for', label: 'Suitable For', type: 'text' },
      { key: 'finish', label: 'Finish', type: 'text' },
      { key: 'series', label: 'Series', type: 'text' },

      { key: 'domestic_warranty', label: 'Domestic Warranty', type: 'text' },
      { key: 'domestic_warranty_unit', label: 'Domestic Warranty - Measuring Unit', type: 'select', options: ['Years', 'Months', 'Days'] },
      { key: 'net_quantity', label: 'Net Quantity', type: 'text' },
      { key: 'pack_of', label: 'Pack Of', type: 'text' },

    ],
  },
];

export const IMAGE_PLATFORMS = [
  { key: 'amazon', label: 'Amazon', color: 'bg-amber-100 text-amber-800' },
  { key: 'a_amazon', label: 'A+ Amazon', color: 'bg-amber-100 text-amber-800' },
  { key: 'flipkart', label: 'Flipkart', color: 'bg-blue-100 text-blue-800' },
  { key: 'raw_photo', label: 'Raw Photo', color: 'bg-emerald-100 text-emerald-800' },
];

export function getPlatform(key: string): PlatformConfig | undefined {
  return PLATFORMS.find((p) => p.key === key);
}
