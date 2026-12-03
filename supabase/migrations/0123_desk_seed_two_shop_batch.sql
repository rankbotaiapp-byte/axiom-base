-- Desk seed: STEDFAST PLUMBING & DRAIN + Grants Pass Electric (Josephine County outreach batch).

update preloaded_leads
set
  lead_slug = 'stedfast-plumbing-drain',
  business_name = 'STEDFAST PLUMBING & DRAIN',
  contact_name = 'STEDFAST PLUMBING & DRAIN',
  trade_type = 'plumbing',
  trade_label = 'Plumbing',
  niche = 'plumbing',
  city = 'Grants Pass',
  county = 'Josephine County',
  state = 'OR',
  zip_code = '97526',
  contact_phone = '(541) 660-3545',
  phone_e164 = '+15416603545',
  hero_image_url = '/media/stedfast-plumbing-drain.png',
  hero_video_url = '',
  visual_mode = 'custom_hero',
  visual_status = 'approved',
  hero_image_status = 'valid',
  hero_image_width = 1920,
  qa_approved = true,
  prime_score = 78,
  line_type = 'mobile',
  verified_caller_name = 'STEDFAST PLUMBING',
  has_website = true,
  website = 'https://www.stedfastplumbing.com',
  active = true,
  claimed = false
where business_name ilike '%stedfast%' or lead_slug in ('stedfast-plumbing-drains', 'stedfast-plumbing-drain');

insert into preloaded_leads (
  id, business_name, trade_type, trade_label, city, county, state, zip_code, lead_slug,
  contact_phone, phone_e164, contact_name, contact_email, website, has_website,
  niche, source, claimed, active,
  hero_image_url, hero_video_url, visual_mode, visual_status, hero_image_status, hero_image_width,
  qa_approved, prime_score, line_type, verified_caller_name
)
select
  'lead_grants_pass_electric',
  'Grants Pass Electric',
  'electrical',
  'Electrical',
  'Grants Pass',
  'Josephine County',
  'OR',
  '97526',
  'grants-pass-electric',
  '(541) 659-6375',
  '+15416596375',
  'Grants Pass Electric',
  'grantspasselectric@outlook.com',
  'https://grantspasselectric.com',
  true,
  'electrical',
  'desk-seed-company-videos',
  false,
  true,
  '/media/grants-pass-electric.png',
  '',
  'custom_hero',
  'approved',
  'valid',
  1920,
  true,
  76,
  'mobile',
  'Grants Pass Electric'
where not exists (select 1 from preloaded_leads where lead_slug = 'grants-pass-electric');

update preloaded_leads
set
  business_name = 'Grants Pass Electric',
  contact_phone = '(541) 659-6375',
  phone_e164 = '+15416596375',
  contact_email = 'grantspasselectric@outlook.com',
  trade_type = 'electrical',
  trade_label = 'Electrical',
  niche = 'electrical',
  city = 'Grants Pass',
  county = 'Josephine County',
  state = 'OR',
  zip_code = '97526',
  hero_image_url = '/media/grants-pass-electric.png',
  visual_mode = 'custom_hero',
  visual_status = 'approved',
  hero_image_status = 'valid',
  qa_approved = true,
  prime_score = greatest(coalesce(prime_score, 0), 76),
  website = 'https://grantspasselectric.com',
  has_website = true,
  active = true,
  claimed = false
where lead_slug = 'grants-pass-electric';

insert into shops (id, slug, name, niche, tagline, address, hero_image_url)
select 'shop_stedfast', 'stedfast-plumbing-drain', 'STEDFAST PLUMBING & DRAIN', 'plumbing', '', 'Grants Pass, OR 97526', '/media/stedfast-plumbing-drain.png'
where not exists (select 1 from shops where slug = 'stedfast-plumbing-drain');

insert into shops (id, slug, name, niche, tagline, address, hero_image_url)
select 'shop_grants_pass_electric', 'grants-pass-electric', 'Grants Pass Electric', 'electrical', '', 'Grants Pass, OR 97526', '/media/grants-pass-electric.png'
where not exists (select 1 from shops where slug = 'grants-pass-electric');

update shops set name = 'STEDFAST PLUMBING & DRAIN', niche = 'plumbing', hero_image_url = '/media/stedfast-plumbing-drain.png'
where slug = 'stedfast-plumbing-drain';

update shops set name = 'Grants Pass Electric', niche = 'electrical', hero_image_url = '/media/grants-pass-electric.png'
where slug = 'grants-pass-electric';