// Ready-to-send training templates. Edit the text freely - these just pre-fill the Post Training form.
export interface TrainingTemplate {
  key: string;
  department?: 'MET' | 'LAS' | 'LFB' | 'CIV'; // which trainer-panel section it shows in (default MET)
  name: string;
  title: string;
  durationMins: number;
  requiresIpp: boolean; // true = only members with IPP + Advanced can attend
  requiredRoleKeys?: string[]; // overrides requiresIpp: role keys from REQUESTABLE_ROLES that are needed (editable per training)
  vcLabel?: string; // text in the room name: "🚨 DND <vcLabel> Training 🚨" (defaults to the title minus "Training")
  description: string;
}

export const TRAINING_TEMPLATES: TrainingTemplate[] = [
  {
    key: 'trained-civilian',
    department: 'CIV',
    name: 'Trained Civilian',
    title: 'Trained Civilian Training',
    durationMins: 60,
    requiresIpp: false,
    requiredRoleKeys: [],
    vcLabel: 'Trained Civilian',
    description:
      '**Central Operations – Trained Civilian - Training**\n\nBefore attending your Trained Civilian training, please make sure you meet all the requirements below.\n\n**Requirements:**\n\n**1. Working Microphone**\nYou must have a working microphone so you can communicate throughout the training.\n\n**2. Completed Application**\nYou must have submitted a Trained Civilian application before attending.\n\n**3. Arrive 5 Minutes Early**\nYou must be in the waiting area at least 5 minutes before the scheduled training starts.\n\n**Please Note:** Failure to meet these requirements may result in you being unable to take part in the training. (Any issues message me directly)',
  },
  {
    key: 'ced',
    name: 'CED Training',
    title: 'CED Training',
    durationMins: 60,
    requiresIpp: false,
    requiredRoleKeys: ['ipp'],
    vcLabel: 'CED',
    description:
      'Conducted Energy Device (Taser): authority to draw and use, warnings, aftercare and post-use reporting.\n\n**Requirements**\n• IPP completed\n• Working microphone\n• Be in the waiting VC 5 minutes before the start',
  },
  {
    key: 'ipp-induction',
    name: 'IPP Induction',
    title: 'IPP Induction Training',
    durationMins: 60,
    requiresIpp: false,
    description:
      'Introduction to policing on the server: radio procedure, stop & search basics, arrests, and general conduct.\n\n**Requirements**\n• Working microphone\n• Be in the waiting VC 5 minutes before the start\n• Come in correct uniform',
  },
  {
    key: 'advanced-driver',
    name: 'Advanced Driver Course',
    title: 'Advanced Driver Course',
    durationMins: 90,
    requiresIpp: false,
    requiredRoleKeys: ['ipp'],
    description:
      'Learn response driving, vehicle control and safe use of emergency equipment, finishing with a practical assessment.\n\n**Requirements**\n• IPP completed\n• Working microphone\n• Be in the waiting VC 5 minutes before the start',
  },
  {
    key: 'tpac',
    name: 'TPAC Training',
    title: 'TPAC Training',
    durationMins: 90,
    requiresIpp: true,
    description:
      'Tactical Pursuit and Containment: authority to engage, tactical contact, containment and radio commentary.\n\n**Requirements**\n• IPP + Advanced Driver\n• Working microphone\n• Be in the waiting VC 5 minutes before the start',
  },
  {
    key: 'pursuit-tactical-advisor',
    name: 'Pursuit Tactical Advisor',
    title: 'Pursuit Tactical Advisor Qualification',
    durationMins: 90,
    requiresIpp: true,
    description:
      'Qualification for Pursuit Tactical Advisors: running and advising on pursuits, authorising tactics and directing units over the radio.\n\n**Requirements**\n• Hold the rank above Constable\n• Working microphone\n• Be in the waiting VC 5 minutes before the start',
  },
  {
    key: 'roads-policing',
    name: 'Roads Policing Induction',
    title: 'Roads Policing Induction',
    durationMins: 60,
    requiresIpp: true,
    description:
      'Traffic enforcement, ANPR, motorway procedures and collision scenes.\n\n**Requirements**\n• IPP + Advanced Driver\n• Working microphone\n• Be in the waiting VC 5 minutes before the start',
  },
  {
    key: 'response-refresher',
    name: 'Response Driving Refresher',
    title: 'Response Driving Refresher',
    durationMins: 45,
    requiresIpp: true,
    description:
      'Refresher for qualified drivers: blue-light driving, junction procedure and vehicle positioning.\n\n**Requirements**\n• IPP + Advanced Driver\n• Working microphone',
  },
  {
    key: 'public-order-1',
    name: 'Public Order 1',
    title: 'Public Order 1 Training',
    durationMins: 90,
    requiresIpp: true,
    description:
      'Public Order Level 1: PSU basics, formations, shield tactics and radio discipline.\n\n**Requirements**\n• IPP + Advanced Driver\n• Working microphone\n• Be in the waiting VC 5 minutes before the start',
  },
  {
    key: 'public-order-2',
    name: 'Public Order 2',
    title: 'Public Order 2 Training',
    durationMins: 90,
    requiresIpp: true,
    description:
      'Public Order Level 2: advanced PSU tactics, dispersal authority and incident command.\n\n**Requirements**\n• IPP + Advanced Driver\n• Working microphone\n• Be in the waiting VC 5 minutes before the start',
  },
  {
    key: 'public-order-3',
    name: 'Public Order 3',
    title: 'Public Order 3 Training',
    durationMins: 90,
    requiresIpp: true,
    description:
      'Public Order Level 3: PSU command, planning and deployment of public order operations.\n\n**Requirements**\n• IPP + Advanced Driver\n• Working microphone\n• Be in the waiting VC 5 minutes before the start',
  },
];
