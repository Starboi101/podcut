// Teams preview. Nothing here is real yet: teams need real sign-in first.
// These made-up people and teams show how the Teams page will look and feel.

export type Role = 'Owner' | 'Editor' | 'Commenter'

export const ROLE_SAYS: Record<Role, string> = {
  Owner: 'Everything, including invites',
  Editor: 'Cut, edit and add versions',
  Commenter: 'Listen and leave notes',
}

export interface Person {
  id: string
  name: string
  color: string
}

export const PEOPLE: Record<string, Person> = {
  sam: { id: 'sam', name: 'Sam Okafor', color: '#E9C9A8' },
  lena: { id: 'lena', name: 'Lena Varga', color: '#8FB3D9' },
  theo: { id: 'theo', name: 'Theo Mills', color: '#BFC9A8' },
  ana: { id: 'ana', name: 'Ana Ruiz', color: '#E3A6B4' },
  jo: { id: 'jo', name: 'Jo Park', color: '#C9B6F2' },
}

export interface Team {
  id: string
  // What the team is attached to: a whole show, series or collection, or one piece.
  showName: string
  pieceTitle?: string
  name: string
  palette: number
  members: { person: string; role: Role }[] // you are always the Owner here
  you: Role
}

export const TEAMS: Team[] = [
  {
    id: 't1',
    showName: 'Kitchen Radio',
    name: 'Kitchen Radio',
    palette: 0,
    you: 'Owner',
    members: [
      { person: 'sam', role: 'Editor' },
      { person: 'lena', role: 'Commenter' },
      { person: 'theo', role: 'Commenter' },
    ],
  },
  {
    id: 't2',
    showName: 'The Salt Year',
    name: 'The Salt Year',
    palette: 1,
    you: 'Owner',
    members: [{ person: 'ana', role: 'Editor' }],
  },
  {
    id: 't3',
    showName: 'Small Hours',
    pieceTitle: 'The lighthouse keeper',
    name: 'The lighthouse keeper',
    palette: 2,
    you: 'Owner',
    members: [{ person: 'jo', role: 'Commenter' }],
  },
]

export const INVITE: Team & { from: string } = {
  id: 't4',
  from: 'jo',
  showName: 'Field Notes',
  name: 'Field Notes',
  palette: 4,
  you: 'Commenter',
  members: [
    { person: 'jo', role: 'Owner' },
    { person: 'theo', role: 'Editor' },
  ],
}

export interface Activity {
  id: string
  person: string
  text: string
  where: string
  quote?: string
  ago: string
}

export const ACTIVITY: Activity[] = [
  { id: 'a1', person: 'sam', text: 'left a note at 12:40', where: 'Ep 01 · Cold Open', quote: 'The cold open runs long. Trim the first breath?', ago: '10m' },
  { id: 'a2', person: 'lena', text: 'resolved 2 notes', where: 'Ep 01 · Cold Open', ago: '1h' },
  { id: 'a3', person: 'ana', text: 'added v3', where: 'Chapter 2 · The ferry', ago: 'yesterday' },
  { id: 'a4', person: 'jo', text: 'joined as Commenter', where: 'The lighthouse keeper', ago: '2d' },
]
