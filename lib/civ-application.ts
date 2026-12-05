import type { Division } from '@/lib/portal-types';

export const CIV_APPLY_PREFIX = 'civ_apply:';

/** The private (ephemeral) welcome message shown when someone clicks Apply on a civilian application. */
export function civApplyWelcomePayload(d: Pick<Division, 'name' | 'status' | 'application_url'>) {
  const open = d.status === 'open';
  const embed = {
    title: 'Welcome to the Central Operations CivOps Application',
    description:
      'Thank you for your interest in joining the Central Operations Trained CivOps Team. At CO, we take our civilian roleplay and scene dedication seriously. We expect all CivOps members to maintain a professional attitude and help create a positive roleplay experience for our community. Any inappropriate behaviour will be dealt with accordingly.',
    color: 5793266,
    fields: [
      {
        name: 'Requirements to Apply',
        value: [
          '• Be mature and sensible.',
          '• Be able to remain professional when dealing with difficult or new service workers.',
          '• Have a good understanding of the server rules.',
          '• Be willing to help members of the community.',
          '• Must be at least 13 years old.',
        ].join('\n'),
      },
      {
        name: 'Before You Apply',
        value:
          'Please ensure you can dedicate time to helping the server and enforcing rules fairly and respectfully. We are looking for individuals who can remain impartial, communicate effectively, and represent the server in a professional manner.\n\nGood luck with your application!',
      },
      {
        name: 'Questions?',
        value: 'If you have any questions or experience any issues, please contact Support and request a member of the CivOps Command Team.',
      },
    ],
    footer: { text: 'Central Operations Portal' },
  };

  if (!open) return { embeds: [{ ...embed, description: `**${d.name} is currently closed.**\n\n${embed.description}` }], components: [], flags: 64 };
  if (!d.application_url) {
    return { embeds: [{ ...embed, footer: { text: 'The application link has not been added yet - please check back soon.' } }], components: [], flags: 64 };
  }
  return {
    embeds: [embed],
    components: [{ type: 1, components: [{ type: 2, style: 5, label: 'Continue to Application', url: d.application_url }] }],
    flags: 64,
  };
}
