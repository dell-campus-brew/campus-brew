-- Campus Brew — menu and pickup slots
-- Safe to run more than once: existing rows are left alone.

INSERT INTO menu_items (code, name, category, price, description, emoji, tag, sort_order) VALUES
  ('filter',   'Filter Coffee',           'Coffee & tea', 250, 'Strong, milky, classic. The 8am lecture survival kit.', '☕', 'Popular', 1),
  ('cappu',    'Cappuccino',              'Coffee & tea', 320, 'Double shot with soft steamed milk and a cocoa dust.',  '🥛', NULL,      2),
  ('cortado',  'Cortado',                 'Coffee & tea', 300, 'Equal parts espresso and warm milk. Small but mighty.', '☕', NULL,      3),
  ('chai',     'Masala Chai Latte',       'Coffee & tea', 340, 'Spiced chai, gently sweetened, steamed to order.',      '🫖', NULL,      4),
  ('matcha',   'Matcha Latte',            'Coffee & tea', 380, 'Stone-ground matcha whisked with your choice of milk.', '🍵', 'Veg',     5),
  ('icedlat',  'Iced Latte',              'Cold drinks',  360, 'Espresso over milk and ice. Cold, smooth, reliable.',   '🧊', NULL,      6),
  ('coldbrew', 'Cold Brew',               'Cold drinks',  380, 'Steeped 16 hours for a mellow, low-acid kick.',         '🥤', 'Popular', 7),
  ('icedm',    'Iced Matcha',             'Cold drinks',  400, 'Matcha, milk and ice shaken until frothy.',             '🍵', NULL,      8),
  ('lime',     'Fresh Lime Soda',         'Cold drinks',  280, 'Sweet or salted — your call. Very refreshing.',         '🍋', NULL,      9),
  ('toastie',  'Cheese Toastie',          'Snacks',       450, 'Three cheeses, sourdough, pressed until golden.',       '🥪', 'Popular', 10),
  ('sandw',    'Masala Grilled Sandwich', 'Snacks',       420, 'Spiced potato and chutney, grilled crisp.',             '🥙', NULL,     11),
  ('puff',     'Veg Puff',                'Snacks',       220, 'Flaky pastry, spiced veg filling, still warm.',         '🥐', NULL,     12),
  ('samosa',   'Samosa (2 pieces)',       'Snacks',       250, 'Crisp shells, potato and pea filling, mint chutney.',   '🔺', NULL,     13),
  ('banana',   'Banana Bread',            'Snacks',       300, 'Toasted slice, a little butter, very good with coffee.','🍌', NULL,     14),
  ('pasta',    'Pasta Cup',               'Meals',        550, 'Penne in tomato-basil sauce, in a grab-and-go cup.',    '🍝', NULL,     15),
  ('rice',     'Rice Bowl',               'Meals',        620, 'Rice, chickpea curry, crunchy slaw and a lime wedge.',  '🍚', 'Veg',    16),
  ('wrap',     'Egg & Veg Wrap',          'Meals',        480, 'Spiced egg, peppers and greens in a warm wrap.',        '🌯', NULL,     17)
ON CONFLICT (code) DO NOTHING;

-- 9:00 am to 4:45 pm in 15-minute steps, six orders each.
INSERT INTO pickup_slots (slot_time, capacity)
SELECT t::time, 6
FROM generate_series(timestamp '2000-01-01 09:00', timestamp '2000-01-01 16:45',
                     interval '15 minutes') AS t
ON CONFLICT (slot_time) DO NOTHING;
