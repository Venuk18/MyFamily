export type FamilyMember = {
  id: string;
  name: string;
  shortName: string;
  relation: string;
  initials: string;
  avatarTone: string;
  online?: boolean;
};

export type ConversationType = "group" | "direct";

export type MessageAttachment =
  | { kind: "image"; url: string; caption?: string }
  | { kind: "voice"; durationSec: number; transcript?: string };

export type ChatMessage = {
  id: string;
  conversationId: string;
  senderId: string;
  text: string;
  timestamp: string;
  dayLabel?: string;
  attachment?: MessageAttachment;
};

export type Conversation = {
  id: string;
  title: string;
  subtitle: string;
  type: ConversationType;
  unreadCount: number;
  memberIds: string[];
  iconKey: "family" | "men" | "women" | "cousins" | "siblings" | "direct";
};

export type FamilyEvent = {
  id: string;
  month: string;
  day: string;
  title: string;
  time: string;
  location: string;
  attendeeIds: string[];
};

export type FamilyBirthday = {
  id: string;
  memberId: string;
  label: string;
  inDays: number;
};

export type FamilyMemory = {
  id: string;
  authorId: string;
  title: string;
  caption: string;
  timeAgo: string;
  likes: number;
  comments: number;
};

export const DEMO_FAMILY_NAME = "The Sharma Family";
export const CURRENT_DEMO_USER_ID = "arjun";

export const DEMO_MEMBERS: FamilyMember[] = [
  {
    id: "rajesh",
    name: "Rajesh Sharma",
    shortName: "Rajesh (Dad)",
    relation: "Father",
    initials: "RS",
    avatarTone: "avatar-green",
    online: true,
  },
  {
    id: "sunita",
    name: "Sunita Sharma",
    shortName: "Sunita (Mum)",
    relation: "Mother",
    initials: "SS",
    avatarTone: "avatar-pink",
    online: true,
  },
  {
    id: "arjun",
    name: "Arjun Sharma",
    shortName: "Arjun",
    relation: "Son",
    initials: "AS",
    avatarTone: "avatar-profile",
    online: true,
  },
  {
    id: "priya",
    name: "Priya Sharma",
    shortName: "Priya",
    relation: "Daughter",
    initials: "PS",
    avatarTone: "avatar-sun",
    online: true,
  },
  {
    id: "amit",
    name: "Amit Sharma",
    shortName: "Amit Uncle",
    relation: "Uncle",
    initials: "AM",
    avatarTone: "avatar-blue",
  },
  {
    id: "ananya",
    name: "Ananya Sharma",
    shortName: "Ananya",
    relation: "Cousin",
    initials: "AN",
    avatarTone: "avatar-sun",
  },
  {
    id: "meera",
    name: "Meera Sharma",
    shortName: "Dadi (Meera)",
    relation: "Grandmother",
    initials: "MS",
    avatarTone: "avatar-pink",
  },
];

export const INITIAL_CONVERSATIONS: Conversation[] = [
  {
    id: "main-family",
    title: "Main Family Group",
    subtitle: "Everyone in The Sharma Family",
    type: "group",
    unreadCount: 250,
    memberIds: ["rajesh", "sunita", "arjun", "priya", "amit", "ananya", "meera"],
    iconKey: "family",
  },
  {
    id: "mens-group",
    title: "Men's Group",
    subtitle: "Rajesh, Arjun & Amit",
    type: "group",
    unreadCount: 3,
    memberIds: ["rajesh", "arjun", "amit"],
    iconKey: "men",
  },
  {
    id: "womens-group",
    title: "Women's Group",
    subtitle: "Sunita, Priya, Ananya & Meera",
    type: "group",
    unreadCount: 0,
    memberIds: ["sunita", "priya", "ananya", "meera"],
    iconKey: "women",
  },
  {
    id: "cousins-group",
    title: "Cousins Group",
    subtitle: "Arjun, Priya & Ananya",
    type: "group",
    unreadCount: 4,
    memberIds: ["arjun", "priya", "ananya"],
    iconKey: "cousins",
  },
  {
    id: "siblings-group",
    title: "Siblings Group",
    subtitle: "Arjun & Priya",
    type: "group",
    unreadCount: 1,
    memberIds: ["arjun", "priya"],
    iconKey: "siblings",
  },
  {
    id: "dm-sunita",
    title: "Sunita Sharma",
    subtitle: "Direct message · Mother",
    type: "direct",
    unreadCount: 2,
    memberIds: ["arjun", "sunita"],
    iconKey: "direct",
  },
  {
    id: "dm-rajesh",
    title: "Rajesh Sharma",
    subtitle: "Direct message · Father",
    type: "direct",
    unreadCount: 0,
    memberIds: ["arjun", "rajesh"],
    iconKey: "direct",
  },
  {
    id: "dm-priya",
    title: "Priya Sharma",
    subtitle: "Direct message · Sister",
    type: "direct",
    unreadCount: 1,
    memberIds: ["arjun", "priya"],
    iconKey: "direct",
  },
];

export const INITIAL_MESSAGES: Record<string, ChatMessage[]> = {
  "main-family": [
    {
      id: "mf-1",
      conversationId: "main-family",
      senderId: "sunita",
      text: "Good morning everyone! Dadi's 75th birthday gathering is coming up next weekend. Should we host it on Saturday evening or Sunday lunch?",
      timestamp: "3 days ago · 9:15 AM",
      dayLabel: "3 days ago",
    },
    {
      id: "mf-2",
      conversationId: "main-family",
      senderId: "amit",
      text: "Sunday lunch works much better for us — Ananya has a Saturday morning workshop and we'd have to rush.",
      timestamp: "3 days ago · 10:02 AM",
    },
    {
      id: "mf-3",
      conversationId: "main-family",
      senderId: "meera",
      text: "Sunday afternoon in the garden sounds lovely. I don't want anyone driving back late at night.",
      timestamp: "3 days ago · 11:20 AM",
    },
    {
      id: "mf-4",
      conversationId: "main-family",
      senderId: "priya",
      text: "Agreed on Sunday! Also, Amit Uncle suggested moving the date from Saturday Jan 3 to Sunday Jan 4 so everyone can make it comfortably.",
      timestamp: "2 days ago · 1:45 PM",
      dayLabel: "2 days ago",
    },
    {
      id: "mf-5",
      conversationId: "main-family",
      senderId: "rajesh",
      text: "Decision locked: Sunday, January 4 at 1:00 PM at our home. I'll handle the catering order from Spice Garden.",
      timestamp: "2 days ago · 6:30 PM",
    },
    {
      id: "mf-6",
      conversationId: "main-family",
      senderId: "ananya",
      text: "Yay! I'm bringing the mango cheesecake and putting together a family photo slideshow.",
      timestamp: "Yesterday · 11:10 AM",
      dayLabel: "Yesterday",
      attachment: {
        kind: "image",
        url: "https://images.unsplash.com/photo-1511895426328-dc8714191300?auto=format&fit=crop&w=640&q=80",
        caption: "Found this old picnic photo for Dadi's slideshow!",
      },
    },
    {
      id: "mf-7",
      conversationId: "main-family",
      senderId: "sunita",
      text: "@Arjun, can you pick up Dadi's framed portrait from the framing shop on Friday and bring the Bluetooth speaker?",
      timestamp: "Yesterday · 5:40 PM",
    },
    {
      id: "mf-8",
      conversationId: "main-family",
      senderId: "rajesh",
      text: "Also Arjun, please confirm if you're picking up Amit Uncle and Ananya from the station at 11:30 AM on Sunday.",
      timestamp: "Today · 8:50 AM",
      dayLabel: "Today",
      attachment: {
        kind: "voice",
        durationSec: 18,
        transcript: "Hey Arjun, just let me know by tonight about the station pickup so I can plan the cars.",
      },
    },
  ],
  "mens-group": [
    {
      id: "mg-1",
      conversationId: "mens-group",
      senderId: "rajesh",
      text: "Amit, did you check the parking space near the community park for Sunday?",
      timestamp: "Yesterday · 4:10 PM",
    },
    {
      id: "mg-2",
      conversationId: "mens-group",
      senderId: "amit",
      text: "Yes, plenty of space on the east side. Also Arjun, bring your cricket bat if we get an hour after lunch!",
      timestamp: "Yesterday · 4:22 PM",
    },
    {
      id: "mg-3",
      conversationId: "mens-group",
      senderId: "rajesh",
      text: "Don't forget the extra folding chairs from the terrace storage.",
      timestamp: "Today · 9:05 AM",
    },
  ],
  "womens-group": [
    {
      id: "wg-1",
      conversationId: "womens-group",
      senderId: "sunita",
      text: "Meera Maa, what saree are you wearing on Sunday?",
      timestamp: "Yesterday · 2:15 PM",
    },
    {
      id: "wg-2",
      conversationId: "womens-group",
      senderId: "meera",
      text: "The soft peach silk one Priya gifted me last Diwali!",
      timestamp: "Yesterday · 2:40 PM",
    },
  ],
  "cousins-group": [
    {
      id: "cg-1",
      conversationId: "cousins-group",
      senderId: "ananya",
      text: "Arjun & Priya, let's do a surprise acoustic song for Dadi after cake cutting.",
      timestamp: "Yesterday · 7:15 PM",
    },
    {
      id: "cg-2",
      conversationId: "cousins-group",
      senderId: "priya",
      text: "I'm in! Arjun, are you bringing your guitar?",
      timestamp: "Yesterday · 7:30 PM",
    },
  ],
  "siblings-group": [
    {
      id: "sg-1",
      conversationId: "siblings-group",
      senderId: "priya",
      text: "Hey bro, split the gift voucher for Dadi 50/50? I already ordered the shawl.",
      timestamp: "Today · 10:15 AM",
    },
  ],
  "dm-sunita": [
    {
      id: "dms-1",
      conversationId: "dm-sunita",
      senderId: "sunita",
      text: "Beta, have you been eating properly while travelling? Call me once you're free.",
      timestamp: "Yesterday · 8:45 PM",
    },
    {
      id: "dms-2",
      conversationId: "dm-sunita",
      senderId: "sunita",
      text: "I packed your favorite besan laddoos for when you come home Sunday!",
      timestamp: "Today · 8:10 AM",
    },
  ],
  "dm-rajesh": [
    {
      id: "dmr-1",
      conversationId: "dm-rajesh",
      senderId: "arjun",
      text: "Reached the hotel safely, Dad. Catching up on work now.",
      timestamp: "3 days ago · 9:00 PM",
    },
    {
      id: "dmr-2",
      conversationId: "dm-rajesh",
      senderId: "rajesh",
      text: "Good. Drive safe on the way back.",
      timestamp: "3 days ago · 9:12 PM",
    },
  ],
  "dm-priya": [
    {
      id: "dmp-1",
      conversationId: "dm-priya",
      senderId: "priya",
      text: "Ping me before you leave for the framing shop, I'll send the receipt.",
      timestamp: "Today · 11:05 AM",
    },
  ],
};

export const DEMO_EVENTS: FamilyEvent[] = [
  {
    id: "ev-1",
    month: "JAN",
    day: "04",
    title: "Dadi's 75th Birthday Lunch",
    time: "1:00 PM",
    location: "At home · Garden",
    attendeeIds: ["rajesh", "sunita", "arjun", "priya", "amit", "ananya", "meera"],
  },
  {
    id: "ev-2",
    month: "JAN",
    day: "12",
    title: "Evening Chai & Slideshow",
    time: "5:30 PM",
    location: "Living room",
    attendeeIds: ["sunita", "meera", "priya", "ananya"],
  },
];

export const DEMO_BIRTHDAYS: FamilyBirthday[] = [
  {
    id: "bd-1",
    memberId: "meera",
    label: "Meera Sharma (Dadi)'s 75th birthday",
    inDays: 9,
  },
  {
    id: "bd-2",
    memberId: "sunita",
    label: "Sunita Sharma (Mum)'s birthday",
    inDays: 24,
  },
];

export const DEMO_MEMORIES: FamilyMemory[] = [
  {
    id: "mem-1",
    authorId: "sunita",
    title: "weekend together",
    caption: "“The best kind of Sunday is the one spent around this table.”",
    timeAgo: "1 day ago",
    likes: 6,
    comments: 3,
  },
];

export function getMemberById(memberId: string): FamilyMember {
  return (
    DEMO_MEMBERS.find((m) => m.id === memberId) ?? {
      id: memberId,
      name: "Family Member",
      shortName: "Member",
      relation: "Family",
      initials: "FM",
      avatarTone: "avatar-green",
    }
  );
}
