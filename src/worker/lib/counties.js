/**
 * The fixed list of counties a village can belong to (v0.16.0 county paths).
 *
 * A village's address is /<county>/<place>, so the list is fixed: a free-text county would
 * give one place several spellings. Pure data and string handling, no outside service.
 *
 * England uses the 48 ceremonial counties, Wales the 8 preserved counties, Scotland its 33
 * historic counties and Northern Ireland its 6 counties. Never rename or remove a slug once a
 * village uses it, because that changes the village's address. Add a redirect instead.
 */

const NATIONS = [
  ['England', ['Bedfordshire', 'Berkshire', 'Bristol', 'Buckinghamshire', 'Cambridgeshire', 'Cheshire',
    'City of London', 'Cornwall', 'Cumbria', 'Derbyshire', 'Devon', 'Dorset', 'Durham',
    'East Riding of Yorkshire', 'East Sussex', 'Essex', 'Gloucestershire', 'Greater London',
    'Greater Manchester', 'Hampshire', 'Herefordshire', 'Hertfordshire', 'Isle of Wight', 'Kent',
    'Lancashire', 'Leicestershire', 'Lincolnshire', 'Merseyside', 'Norfolk', 'North Yorkshire',
    'Northamptonshire', 'Northumberland', 'Nottinghamshire', 'Oxfordshire', 'Rutland', 'Shropshire',
    'Somerset', 'South Yorkshire', 'Staffordshire', 'Suffolk', 'Surrey', 'Tyne and Wear',
    'Warwickshire', 'West Midlands', 'West Sussex', 'West Yorkshire', 'Wiltshire', 'Worcestershire']],
  ['Scotland', ['Aberdeenshire', 'Angus', 'Argyll', 'Ayrshire', 'Banffshire', 'Berwickshire', 'Bute',
    'Caithness', 'Clackmannanshire', 'Dumfriesshire', 'Dunbartonshire', 'East Lothian', 'Fife',
    'Inverness-shire', 'Kincardineshire', 'Kinross-shire', 'Kirkcudbrightshire', 'Lanarkshire',
    'Midlothian', 'Moray', 'Nairnshire', 'Orkney', 'Peeblesshire', 'Perthshire', 'Renfrewshire',
    'Ross and Cromarty', 'Roxburghshire', 'Selkirkshire', 'Shetland', 'Stirlingshire', 'Sutherland',
    'West Lothian', 'Wigtownshire']],
  ['Wales', ['Clwyd', 'Dyfed', 'Gwent', 'Gwynedd', 'Mid Glamorgan', 'Powys', 'South Glamorgan',
    'West Glamorgan']],
  ['Northern Ireland', ['Antrim', 'Armagh', 'Down', 'Derry', 'Fermanagh', 'Tyrone']],
];

const slugOf = name => name.toLowerCase().replace(/[^a-z0-9]+/g, '-');

/** Every county as { slug, name, nation }, grouped by nation in the order above. */
export const COUNTIES = NATIONS.flatMap(([nation, names]) => names.map(name => ({ slug: slugOf(name), name, nation })));

const bySlug = new Map(COUNTIES.map(c => [c.slug, c]));

/** The county for a slug, or null when it is not on the list. */
export const countyBySlug = slug => bySlug.get(String(slug || '').trim().toLowerCase()) || null;

/** Display name for a stored county slug, or '' when the village has none yet. */
export const countyName = slug => countyBySlug(slug)?.name || '';

/** <option> elements grouped by nation for a county <select>. Names need no escaping. */
export function countyOptions(selected = '') {
  return '<option value="">Choose a county</option>' + NATIONS.map(([nation, names]) =>
    `<optgroup label="${nation}">${names.map(name => {
      const slug = slugOf(name);
      return `<option value="${slug}"${slug === selected ? ' selected' : ''}>${name}</option>`;
    }).join('')}</optgroup>`).join('');
}
