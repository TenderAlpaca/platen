// The pieces handed out in typing class. All written for Platen, all plain
// ASCII a typewriter can type (no curly quotes, no dashes but the double hyphen).
//
// Rough drafts mark their pen corrections inline:
//   {old|new}  struck out and rewritten above
//   {old|}     struck out
//   {|new}     added with a caret
// What you type is the corrected text.

export const LETTERS = [
  { id: 'l-ribbons', title: 'Ribbons on order', text: `Dear Sirs,

Please send us by return post two dozen black
typewriter ribbons for the Underwood No. 5, and one
dozen in black and red. The last box arrived with
three ribbons dried out, and we would be grateful if
you could replace them at no charge. Our account
number is 4471.

We should also like your price list for carbon paper,
in both the light and the heavy weight.

Yours faithfully,
H. Pemberton, Office Manager` },
  { id: 'l-room', title: 'A room for the summer', text: `Dear Mrs. Varga,

Thank you for your kind letter of the twelfth. I
should very much like to take the front room from the
first of July until the end of August, if it is still
free. I will be working at the cannery during the day
and shall not need lunch, but I would be glad of
breakfast and supper.

I arrive on the evening train. Please do not trouble
to meet me; I know the way from the station.

With best wishes,
Anna Kertesz` },
  { id: 'l-notice', title: 'Notice to all staff', text: `To all staff:

From Monday the front office will open at half past
eight instead of nine. The post will be collected
twice a day, at eleven and at four, so please have
outgoing letters signed and in the tray before then.

Typists are reminded that carbon copies must be filed
the same day. Spoiled sheets go in the bin by the
door, not in the basket under your desk.

The coffee machine has been repaired. Please be gentle
with it.

J. R. Whitcombe` },
  { id: 'l-reference', title: 'A reference', text: `To whom it may concern,

Miss Eleanor Hale worked in this office as a shorthand
typist from March 1952 until last month, when she left
to be married. She is quick and accurate, takes
dictation at a hundred and twenty words a minute, and
kept our files in better order than they have been
before or since.

She is punctual, discreet and good humoured, and we
were very sorry to lose her. I recommend her without
reservation.

Yours faithfully,
Arthur Lindqvist, Senior Partner` },
  { id: 'l-lighthouse', title: 'From the lighthouse', text: `Dear Tom,

The relief boat came at last this morning, four days
late because of the weather, with your parcel and two
months of newspapers. Thank you for the books. I have
already started the one about the Arctic, which seems
the right thing to read out here.

We had a gale on Tuesday that took the paint off the
north side of the tower. The lamp kept burning all
night and I sat up with it. Write soon and tell me
everything.

Your brother,
Will` },
];

export const DRAFTS = [
  { id: 'd-scarf', title: 'Thank you for the scarf', text: `Dear Aunt {Rosa|Rose},

Thank you {very much|} for the {lovely|beautiful} scarf. It
arrived {on Tuesday|just in time} for the {cold|first cold}
weather, and I have worn it every day since. {Mother says it|It}
is {the|exactly the} colour of the {woods|beech woods} in October.

{I hope|We all hope} you will come to us {for|at} Christmas.

With love,
Peter` },
  { id: 'd-advert', title: 'Advertisement for the paper', text: `WANTED: {A|An experienced} typist for a {small|busy} solicitor's
office in the town centre. {Must type|Speed of} sixty words a
minute{|, accurate} and {be able to take|good} shorthand. Hours
nine to {six|half past five}, Saturdays {free|until one}.

Apply in writing{, giving references,|} to Box 214, {stating|with}
{age and|} experience and salary {wanted|expected}.` },
  { id: 'd-complaint', title: 'A letter of complaint', text: `Dear Sir,

I {wish|am writing} to complain about the {typewriter|portable typewriter}
I {got|bought} from your shop on the {3rd|third} of this month.
The {e|letter e} sticks, the bell does not ring, and
the ribbon {reverse|will not reverse} at the end of the spool.
{This is|} {Not|It is not} what I expect from a machine
{at|costing} forty pounds.

I {want|should like} it repaired or replaced {at once|this week}.

Yours faithfully,
{Mrs|Mrs.} D. Fairbrother` },
];

export const TELEGRAMS = [
  { id: 't-station', title: 'Meet me at the station', to: 'MRS ERZSEBET KOVACS 14 PIAC UTCA DEBRECEN', from: 'BUDAPEST', at: '9 05', office: 'DEBRECEN',
    text: 'ARRIVE KELETI STATION FRIDAY NINE FORTY STOP PLEASE MEET ME STOP BRINGING THE CAT STOP LOVE ILONA' },
  { id: 't-contract', title: 'Contract signed', to: 'HARGREAVES AND SON 6 MILL LANE LEEDS', from: 'LONDON', at: '11 32', office: 'LEEDS',
    text: 'CONTRACT SIGNED THIS MORNING STOP SHIP FIRST TWO HUNDRED UNITS MONDAY STOP WIRE CONFIRMATION STOP PORTER' },
  { id: 't-born', title: 'A baby girl', to: 'MR AND MRS J ABBOTT 22 ORCHARD ROAD DUNDEE', from: 'GLASGOW', at: '7 50', office: 'DUNDEE',
    text: 'BABY GIRL BORN SIX FIFTEEN THIS MORNING STOP BOTH WELL STOP NAMED HER ROSE STOP TELL EVERYONE STOP FRANK' },
  { id: 't-boat', title: 'Missed the boat', to: 'HENRY MARCH ESQ THE LAURELS BATH', from: 'MARSEILLE', at: '16 20', office: 'BATH',
    text: 'MISSED THE BOAT STOP NEXT SAILING TUESDAY STOP SEND FORTY POUNDS CARE OF HOTEL BRISTOL STOP DO NOT TELL MOTHER STOP CHARLES' },
  { id: 't-book', title: 'Your manuscript', to: 'MISS RUTH ADLER 9 ELM STREET BOSTON MASS', from: 'NEW YORK', at: '14 05', office: 'BOSTON',
    text: 'YOUR MANUSCRIPT ACCEPTED STOP ADVANCE OF TWO HUNDRED DOLLARS FOLLOWS BY MAIL STOP CONGRATULATIONS STOP GREENE AND BLAKE' },
  { id: 't-mill', title: 'Storm at the mill', to: 'BAKOS ES TARSA KOSSUTH TER 3 BAJA', from: 'KECSKEMET', at: '6 45', office: 'BAJA',
    text: 'STORM DAMAGE AT THE MILL STOP ROOF GONE NOBODY HURT STOP NEED CARPENTERS AND TAR PAPER STOP WIRE WHEN SENT STOP BAKOS' },
];

/** A rough draft as display lines of pieces, plus the corrected text to type. */
export function parseDraft(text) {
  const lines = text.split('\n').map((line) => {
    const parts = [];
    const re = /\{([^|}]*)\|([^}]*)\}/g;
    let at = 0, m;
    while ((m = re.exec(line))) {
      if (m.index > at) parts.push({ t: line.slice(at, m.index) });
      parts.push({ old: m[1], add: m[2] });
      at = m.index + m[0].length;
    }
    if (at < line.length) parts.push({ t: line.slice(at) });
    return parts;
  });
  const target = lines.map((parts) => parts.map((p) => (p.t != null ? p.t : p.add)).join('')).join('\n')
    .replace(/ {2,}/g, ' ').replace(/ +([,.;:])/g, '$1');
  return { lines, target };
}
