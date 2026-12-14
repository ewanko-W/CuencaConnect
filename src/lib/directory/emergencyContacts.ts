/**
 * The official emergency contacts of Cuenca, Batangas, as published on the
 * municipality's "Cuenca Batangas Emergency Contacts" poster (shared by
 * BFP Riva Cuenca FS). The resident Hotlines page and the Call a Hotline
 * section of the emergency form list exactly these entries, in this order.
 *
 * Names and numbers are proper nouns and are never translated; the role
 * (Fire, Police, Disaster, Medical) is a translation key under
 * resident.directory.roles.
 */
export type EmergencyContactRole = 'fire' | 'police' | 'disaster' | 'medical'

export interface EmergencyContact {
  id: string
  /** Short label as printed on the poster. */
  code: string
  name: string
  role: EmergencyContactRole
  /** Display format; telHref() turns each into a tel: link. */
  numbers: readonly string[]
}

/** Date (Manila) the numbers were last checked against the poster. Update it when they are rechecked. */
export const EMERGENCY_CONTACTS_VERIFIED_ON = '2026-12-14'

export const EMERGENCY_CONTACTS: readonly EmergencyContact[] = [
  {
    id: 'bfp',
    code: 'BFP',
    name: 'Bureau of Fire Protection - Cuenca',
    role: 'fire',
    numbers: ['(043) 740 6367', '0998 396 0089'],
  },
  {
    id: 'pnp',
    code: 'PNP',
    name: 'Philippine National Police - Cuenca',
    role: 'police',
    numbers: ['(043) 342 1887', '+63 915 954 7571'],
  },
  {
    id: 'mdrrmo',
    code: 'MDRRMO',
    name: 'Municipal Disaster Risk Reduction and Management Office - Cuenca',
    role: 'disaster',
    numbers: ['+63 917 834 2607'],
  },
  {
    id: 'medicare',
    code: 'Medicare',
    name: 'Martin Marasigan District Hospital',
    role: 'medical',
    numbers: ['(043) 740 1381'],
  },
]
