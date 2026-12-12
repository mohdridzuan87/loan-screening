/* VSO variant text -> Toyota price list grade, and the name tidy-up. Run: node tests/vso.test.mjs */
import { matchGrade, niceName, mergeOrders } from '../js/vso.js';

let fails = 0;
const eq = (label, got, want) => { if (JSON.stringify(got) !== JSON.stringify(want)) { fails++; console.error('FAIL', label, '\n  got ', JSON.stringify(got), '\n  want', JSON.stringify(want)); } };

/* the price list names as of Dec 2026 (fixed here so a price refresh cannot break the test) */
const GRADES = ['Corolla Cross HEV GR Sport', 'Hilux GR Sport 2.8 AT 4WD', 'Corolla GR Sport', 'Vios 1.5 HEV GR Sport', 'Yaris Cross 1.5S HEV', 'Harrier 2.5 HEV', 'Corolla Cross HEV', 'Camry 2.5 HEV', 'Innova Zenix 2.0 HEV', 'Vellfire 2.5 HEV Executive Lounge', 'Vios 1.5 HEV AT', 'Yaris Cross 1.5S', 'Corolla Cross 1.8V AT', 'Fortuner 2.8 VRZ AT 4WD', 'Fortuner 2.7 SRZ AT 4WD', 'Fortuner 2.4 AT 4WD', 'Vios 1.5E AT', 'Vios 1.5G AT', 'Corolla 1.8G', 'Camry 2.5V AT', 'Yaris 1.5G AT', 'Yaris 1.5E AT', 'Veloz 1.5 AT', 'Innova Zenix 2.0V', 'Alphard 2.4T Executive Lounge', 'Vellfire 2.5', 'Hilux Double Cab 2.8 Rogue AT 4WD', 'Hilux Double Cab 2.4V AT 4WD', 'Hilux Double Cab 2.4E AT 4WD', 'Hilux Double Cab 2.4E MT 4WD', 'Hilux Single Cab 2.4 MT 4WD', 'Hiace Panel Van 3.0 Turbo Diesel', 'Hiace SLWB 2.8 Turbo Diesel'];

/* every variant in the VSO Order model list (42), and the grade each must give; null = not in the price list */
const CASES = {
  'ALPHARD 2.4T AT EXECUTIVE LOUNGE': 'Alphard 2.4T Executive Lounge', 'BZ4X': null,
  'CAMRY 2.5V A/T': 'Camry 2.5V AT', 'CAMRY 2.5 HEV': 'Camry 2.5 HEV',
  'COROLLA 1.8G A/T': 'Corolla 1.8G', 'COROLLA 1.8GR SPORT A/T': 'Corolla GR Sport',
  'COROLLA CROSS 1.8V A/T': 'Corolla Cross 1.8V AT', 'COROLLA CROSS 1.8 HEV A/T': 'Corolla Cross HEV', 'COROLLA CROSS 1.8 HEV GR-S A/T': 'Corolla Cross HEV GR Sport',
  'FORTUNER 2.4 A/T 4X4': 'Fortuner 2.4 AT 4WD', 'FORTUNER 2.8 VRZ A/T 4X4': 'Fortuner 2.8 VRZ AT 4WD', 'FORTUNER 2.7 SRZ A/T 4X4': 'Fortuner 2.7 SRZ AT 4WD',
  'GR COROLLA 1.6T M/T': null, 'GR COROLLA 1.6T A/T': null, 'GR YARIS 1.6L M/T': null, 'GR YARIS 1.6L A/T': null, 'GR86 2.4 M/T': null, 'GR86 2.4 A/T': null,
  'HARRIER 2.5 HEV': 'Harrier 2.5 HEV',
  'HIACE PANEL VAN 3.0 D M/T': 'Hiace Panel Van 3.0 Turbo Diesel', 'HIACE SLWB 2.8D AT WINDOW VAN': 'Hiace SLWB 2.8 Turbo Diesel',
  'HILUX S/CAB 2.4 MT 4X4': 'Hilux Single Cab 2.4 MT 4WD', 'HILUX D/CAB 2.4E MT 4X4': 'Hilux Double Cab 2.4E MT 4WD', 'HILUX D/CAB 2.4E AT 4X4': 'Hilux Double Cab 2.4E AT 4WD',
  'HILUX D/CAB 2.4V AT 4X4': 'Hilux Double Cab 2.4V AT 4WD', 'HILUX D/CAB 2.8 ROGUE AT 4X4': 'Hilux Double Cab 2.8 Rogue AT 4WD', 'HILUX D/CAB 2.8 GR-S AT 4X4': 'Hilux GR Sport 2.8 AT 4WD', 'HILUX D/CAB BEV 4X4': null,
  'INNOVA ZENIX 2.0V': 'Innova Zenix 2.0V', 'INNOVA ZENIX 2.0 HEV': 'Innova Zenix 2.0 HEV', 'URBAN CRUISER': null,
  'VELLFIRE 2.5 AT': 'Vellfire 2.5', 'VELLFIRE 2.5 HEV AT EXECUTIVE LOUNGE': 'Vellfire 2.5 HEV Executive Lounge', 'VELOZ 1.5 A/T': 'Veloz 1.5 AT',
  'VIOS 1.5E AT': 'Vios 1.5E AT', 'VIOS 1.5G AT': 'Vios 1.5G AT', 'VIOS 1.5 HEV AT': 'Vios 1.5 HEV AT', 'VIOS 1.5 HEV GR-S AT': 'Vios 1.5 HEV GR Sport',
  'YARIS 1.5E AT': 'Yaris 1.5E AT', 'YARIS 1.5G AT': 'Yaris 1.5G AT', 'YARIS CROSS 1.5S': 'Yaris Cross 1.5S', 'YARIS CROSS 1.5S HEV': 'Yaris Cross 1.5S HEV'
};
for (const [desc, want] of Object.entries(CASES)) eq(desc, matchGrade(desc, GRADES), want);
eq('lower case and spacing', matchGrade('  vios   1.5g at ', GRADES), 'Vios 1.5G AT');
eq('empty', matchGrade('', GRADES), null);
eq('unknown text', matchGrade('SOMETHING ELSE', GRADES), null);
eq('price list grade names match themselves', GRADES.filter(g => matchGrade(g, GRADES) !== g), []);

eq('name caps', niceName('AHMAD BIN ALI'), 'Ahmad bin Ali');
eq('name binti', niceName('SITI NURHALIZA BINTI TARUDIN'), 'Siti Nurhaliza binti Tarudin');
eq('name a/l', niceName('RAJ A/L KUMAR'), 'Raj a/l Kumar');
eq('name mixed kept', niceName('Ahmad bin Ali'), 'Ahmad bin Ali');
eq('name hyphen', niceName('MOHD ALI-HASSAN'), 'Mohd Ali-Hassan');
eq('name empty', niceName(null), '');

const merged = mergeOrders([{ id: 'a', updated: 1, data: { name: 'old' } }, { id: 'b', updated: 5, data: { name: 'b' } }], [{ id: 'a', updated: 9, data: { name: 'new' } }]);
eq('merge newest wins and sorts', merged.map(o => o.id + ':' + o.data.name), ['a:new', 'b:b']);

if (fails) { console.error(fails + ' failed'); process.exit(1); }
console.log('OK vso');
