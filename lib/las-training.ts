// LAS permissions and requestable roles for the training portal. No imports, so anything can use this file.

/** LAS Silver / Gold: post LAS trainings, request LAS roles, approve / deny LAS role requests. */
export const LAS_SENIOR_IDS = [
  '1545762280199688252', // LAS Gold Command
  '1545762340782473286', // LAS Silver Command
  '1545759916533350481', '1545760169210941480', '1545760325322670222', '1545760357002256469',
  '1545760213330558986', '1556754809225355285', '1545760249934512289', '1545760295702499388',
  '1545760388665180241', '1556743018634154194', '1545760478880469042', '1545760513152258109',
  '1545760953231216750', '1556751482106155038', '1545760905764278333', '1545761007098536016',
  '1545760864701780019',
];

/** LAS Bronze: post LAS trainings and request LAS roles. */
export const LAS_BRONZE_IDS = ['1545761111494889472', '1556751284583792751'];

export const isLasSenior = (roles: string[]) => roles.some((r) => LAS_SENIOR_IDS.includes(r));
export const isLasTrainingStaff = (roles: string[]) => isLasSenior(roles) || roles.some((r) => LAS_BRONZE_IDS.includes(r));

/** Gold / Silver Command roles: only LAS staff or management may request or approve these. */
export const LAS_COMMAND_KEYS = ['las-1545762280199688252', 'las-1545762340782473286'];
export const isLasKey = (key: string) => key.startsWith('las-');

const group = (name: string, ids: string[]) => ids.map((roleId) => ({ group: name, key: `las-${roleId}`, roleId }));

export const LAS_ROLES = [
  ...group('LAS Command', ['1545762280199688252', '1545762340782473286']),
  ...group('LAS Ranks', [
    '1556770178593980457', '1556750944795099237', '1556750813848674445', '1556750720424738948',
    '1556744905211121765', '1556744831961800734', '1556744746460774540',
  ]),
  ...group('LAS Qualifications', [
    '1556759157737127976', '1556758681062735955', '1556759240381694013', '1556759293615673455',
    '1556759407289835570', '1556759759728939018', '1556759833955278910', '1573041766729388143',
    '1556759887013355610',
  ]),
  ...group('LAS Divisions', [
    '1556751394000605335', '1556757696689209524', '1556757860619386890', '1556769953917702265',
    '1545761076996472892', '1545760819256492052',
  ]),
  ...group('LAS LAA', [
    '1572353036603625655', '1556756377630679041', '1556756281728180234', '1556759954164031569',
    '1556757766604062800', '1556760149925040158',
  ]),
  ...group('LAS Command Team', [
    '1545761296606036028', '1545761362389766204', '1556757496461402203', '1545761433592135690',
    '1545761524407336980',
  ]),
];
