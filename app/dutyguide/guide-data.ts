// All the guide content lives here. To add a step, add an object to a question's `steps`.
// A step can have text, images (put the files in /public/dutyguide), or both.

export interface GuideImage {
  src: string;
  title: string;
  caption: string;
}

export interface GuideStep {
  title: string;
  text?: string;
  images?: GuideImage[];
  comingSoon?: boolean;
  link?: { href: string; label: string };
}

export interface GuideQuestion {
  id: string;
  category: string;
  question: string;
  hint: string;
  intro: string;
  steps: GuideStep[];
}

export const QUESTIONS: GuideQuestion[] = [
  {
    id: 'how-to-get-on-duty',
    category: 'Onboarding & Kit',
    question: 'How to get on Duty?',
    hint: 'EUP, radio and MDT sign on',
    intro: 'Follow these steps in order to get ready and go on duty.',
    steps: [
      {
        title: 'Get your EUP',
        text: 'Follow these screens to put on your uniform.',
        images: [
          { src: '/dutyguide/eup-01.webp', title: 'Open the EUP menu', caption: 'Open chat, type /eup, then press Enter.' },
          { src: '/dutyguide/eup-02.webp', title: 'Choose your service', caption: 'Click Metropolitan Police Service in the EUP menu.' },
          { src: '/dutyguide/eup-03.webp', title: 'Select your department', caption: 'Click MPS | Frontline Policing (ERPT).' },
          { src: '/dutyguide/eup-04.webp', title: 'Choose Non Taser', caption: 'Click Non Taser.' },
          { src: '/dutyguide/eup-05.webp', title: 'Pick your uniform', caption: 'Select the outfit you want from the list.' },
        ],
      },
      {
        title: 'Get your kit from the boot',
        text: 'Open your vehicle boot to take your equipment, tools and uniform extras, and to hand them back when you finish.',
        images: [
          { src: '/dutyguide/boot-01.webp', title: 'Open the vehicle boot', caption: 'Go to the rear of your vehicle and select Open Vehicle Boot.' },
          { src: '/dutyguide/boot-02.webp', title: 'Take your kit', caption: 'Use the arrow keys to browse, then press Enter to take or return an item.' },
          { src: '/dutyguide/boot-03.webp', title: 'Return your kit', caption: 'Pick the category, then press Enter on the item you are carrying.' },
        ],
      },
      {
        title: 'Get to know your radio',
        text: 'This is your Sepura radio. Here is every screen you will see and what each key does.',
        images: [
          { src: '/dutyguide/radio-01.webp', title: 'Radio Off', caption: 'Black screen? Switch the radio on before you can receive calls.' },
          { src: '/dutyguide/radio-02.webp', title: 'Home Screen', caption: 'The radio waits here. Incoming calls show up on this screen.' },
          { src: '/dutyguide/radio-03.webp', title: 'Main Menu', caption: 'Press Menu, move with the arrow keys, press Select to open.' },
          { src: '/dutyguide/radio-04.webp', title: 'Categories', caption: 'Arrow keys pick a category. Select opens it, Back returns.' },
          { src: '/dutyguide/radio-05.webp', title: 'Options', caption: 'Adjust screen brightness and display settings here.' },
          { src: '/dutyguide/radio-06.webp', title: 'Incoming PVP Call', caption: 'Green key answers the call. Red key ends or declines it.' },
          { src: '/dutyguide/radio-07.webp', title: 'Callback Request', caption: 'Green key calls the person back. Red key dismisses it.' },
          { src: '/dutyguide/radio-08.webp', title: 'Call Ended', caption: 'The other unit hung up. The radio returns to the home screen.' },
        ],
      },
      {
        title: 'Open the MDT and pick your division',
        text: 'Open the MDT in your vehicle, then choose the app for your division.',
        images: [
          { src: '/dutyguide/mdt-01.webp', title: 'Open the MDT', caption: 'Open chat, type /mdt, then press Enter.' },
          { src: '/dutyguide/mdt-02.webp', title: 'Log in to the Toughbook', caption: 'Turn the Toughbook on, enter your password, then press Enter.' },
          { src: '/dutyguide/mdt-03.webp', title: 'Pick your division', caption: 'Double-click the app for your division. MPS CAD is covered in this guide.' },
        ],
      },
      {
        title: 'Sign on to MPS CAD',
        text: 'Book on duty for the Metropolitan Police Service.',
        images: [
          { src: '/dutyguide/mdt-04.webp', title: 'Fill in the login form', caption: 'Pick your division, enter your pay number and password, then log in.' },
          { src: '/dutyguide/mdt-05.webp', title: 'Scroll down and log in', caption: 'Scroll to the bottom of the form, then press Login to IVMA.' },
          { src: '/dutyguide/mdt-06.webp', title: 'You are booked on', caption: 'Once you can see the Home screen you are booked on and ready for tasking.' },
          { src: '/dutyguide/mdt-07.webp', title: 'Know your main buttons', caption: 'Tap On Patrol to change your status. Only press Urgent Assistance in an emergency.' },
        ],
      },
      {
        title: 'Sign on to LFB System',
        text: 'London Fire Brigade sign-on guide.',
        comingSoon: true,
      },
      {
        title: 'Sign on to LAS System',
        text: 'London Ambulance Service sign-on guide.',
        comingSoon: true,
      },
      {
        title: 'Sign on to LAA System',
        text: 'London Air Ambulance sign-on guide.',
        comingSoon: true,
      },
    ],
  },
  {
    id: 'taser-and-trainings',
    category: 'Qualifications',
    question: 'How do I get my Taser / attend trainings?',
    hint: 'Training Calendar',
    intro: 'Trainings, including Taser, are booked from the Training Calendar.',
    steps: [
      {
        title: 'Find the training',
        text: 'Open the Training Calendar on the portal, or look in the Training Calendar channel in Discord, to see every upcoming training.',
        link: { href: '/dashboard/calendar', label: 'Open the Training Calendar' },
      },
      {
        title: 'Book on and attend',
        text: 'Pick the training you need (for example Taser) and book on to it, then be there when it starts.',
      },
    ],
  },
];
