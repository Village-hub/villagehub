-- Retain existing category IDs and listing assignments wherever possible.
UPDATE OR IGNORE categories SET name = 'Shops', slug = 'shops'
WHERE slug = 'shops-services' AND name = 'Shops & services';

INSERT OR IGNORE INTO categories (village_id, name, slug, sort_order)
SELECT id, 'Shops', 'shops', 4 FROM villages;
INSERT OR IGNORE INTO categories (village_id, name, slug, sort_order)
SELECT id, 'Services', 'services', 5 FROM villages;

-- A village may already have a separate Shops category.
UPDATE listings SET category_id = (
  SELECT id FROM categories WHERE village_id = listings.village_id AND slug = 'shops'
) WHERE category_id IN (
  SELECT id FROM categories WHERE slug = 'shops-services' AND name = 'Shops & services'
    AND village_id = listings.village_id
);
DELETE FROM categories WHERE slug = 'shops-services' AND name = 'Shops & services'
  AND NOT EXISTS (SELECT 1 FROM listings WHERE category_id = categories.id);
