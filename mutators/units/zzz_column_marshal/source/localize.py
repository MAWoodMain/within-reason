"""Bake names for private UnitDefs that are not standalone catalog entries."""
import json
from pathlib import Path

source = Path(__file__).resolve().parent
target = source.parents[2] / 'features/factions/language/en/zzz_column.json'
yards = {
    'worker': ('Field Worker', 'Builds factories, defenses and the Arsenal'),
    'engineer': ('Siege Engineer', 'Builds advanced industry, strategic defenses and the Foundry'),
    'barracks': ('Barracks', 'Trains Field Workers and infantry'),
    'motor_pool': ('Motor Pool', 'Builds vehicles and support trucks'),
    'arsenal': ('Arsenal', 'Produces Siege Engineers, elite infantry, heavy armor and artillery'),
    'foundry': ('Foundry', 'Assembles heavy assault, siege and air defense vehicles'),
    'airstrip': ('Airstrip', 'Builds scouts, light aircraft and flying workshops'),
    'aerodrome': ('Aerodrome', 'Builds advanced aircraft and heavy flying cranes'),
    'wharf': ('Wharf', 'Builds patrol boats, construction tugs and submarines'),
    'drydock': ('Drydock', 'Builds capital ships, advanced submarines and construction barges'),
}
units = {'factions': {'zzz': 'Dust'}, 'names': {}, 'descriptions': {}}
for suffix, (name, description) in yards.items():
    units['names']['zzz_column_' + suffix] = name
    units['descriptions']['zzz_column_' + suffix] = description
for file in ['air', 'base', 'heavy', 'navy', 'strategy', 'support']:
    data = json.loads((source / (file + '.json')).read_text())['units']
    assert data['names'].keys() == data['descriptions'].keys()
    for key in ('names', 'descriptions'):
        assert not units[key].keys() & data[key].keys()
        units[key].update(data[key])
tooltip = 'Dust Column combines fast raiders, improvised aircraft, salvage fleets and long-range siege weapons.'
target.write_text(json.dumps({'units': units, 'ui': {'factionPicker': {'factions': {'zzz': tooltip}}}},
                             indent=2, ensure_ascii=False) + '\n')
