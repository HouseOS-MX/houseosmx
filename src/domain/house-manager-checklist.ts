// Stable IDs are persisted with each daily entry.
export const sections = [
  {
    gapId: "gap-walkthrough",
    title: "Property Inspection (10:00 AM)",
    checks: [
      { id: "walkthrough-1", label: "Completed full property walkthrough" },
      { id: "walkthrough-2", label: "Entrance, reception, lobby, and common areas clean and organized" },
      { id: "walkthrough-3", label: "Bathrooms and kitchen clean, stocked, and presentable" },
      { id: "walkthrough-4", label: "Trash removed and no unpleasant odors" },
      { id: "walkthrough-5", label: "Plants watered, furniture and decorations in good condition" },
      { id: "walkthrough-6", label: "TVs displaying correct activity information" },
      { id: "walkthrough-7", label: "Posters and promotional materials current and correctly displayed" },
      { id: "walkthrough-8", label: "Maintenance or cleanliness issues reported and assigned" },
    ],
  },
  {
    gapId: "gap-daily-info",
    title: "House OS & Daily Information",
    checks: [
      { id: "daily-info-1", label: "Reviewed previous shift handover" },
      { id: "daily-info-2", label: "Reviewed occupancy, arrivals, departures, and late checkouts" },
      { id: "daily-info-3", label: "Reviewed room and bed status" },
      { id: "daily-info-4", label: "Reviewed outstanding maintenance issues and guest complaints" },
      { id: "daily-info-5", label: "Reviewed birthdays, special occasions, groups, and returning guests" },
      { id: "daily-info-6", label: "Verified birthday information collection (100% target)" },
      { id: "daily-info-7", label: "Verified passport information collection (100% target)" },
      { id: "daily-info-8", label: "Assigned missing information to reception for follow-up" },
      { id: "daily-info-9", label: "Established today's top 3–5 operational priorities" },
    ],
  },
  {
    gapId: "gap-morning-huddle",
    title: "Morning Huddle (10:30 AM)",
    team: "Reception, Cleaning & Maintenance",
    checks: [
      { id: "morning-huddle-1", label: "Morning huddle completed (10 minutes maximum)" },
      { id: "morning-huddle-2", label: "Recognized positive staff performance" },
      { id: "morning-huddle-3", label: "Reviewed departures and priority room turnover" },
      { id: "morning-huddle-4", label: "Confirmed cleaning assignments and deadlines" },
      { id: "morning-huddle-5", label: "Reviewed maintenance priorities" },
      { id: "morning-huddle-6", label: "Shared important guest information" },
      { id: "morning-huddle-7", label: "Established shift goals, owners, and deadlines" },
    ],
  },
  {
    gapId: "gap-reception",
    title: "Reception & Guest Experience",
    checks: [
      { id: "reception-1", label: "Conducted unannounced reception observations" },
      { id: "reception-2", label: "Verified check-in procedures are being followed" },
      { id: "reception-3", label: "Verified checkout procedures are being followed" },
      { id: "reception-4", label: "Confirmed Guadalupes are being provided at checkout" },
      { id: "reception-5", label: "Verified reception is collecting birthday and passport information" },
      { id: "reception-6", label: "Confirmed reception is actively promoting activities" },
      { id: "reception-7", label: "Confirmed reception is actively promoting Puebla" },
      { id: "reception-8", label: "Verified reception is following its daily checklist" },
      { id: "reception-9", label: "Confirmed birthdays and special occasions are being recognized" },
      { id: "reception-10", label: "Observed guest interactions and addressed service issues" },
    ],
  },
  {
    gapId: "gap-readiness",
    title: "Room Readiness & Maintenance",
    checks: [
      { id: "readiness-1", label: "Confirmed Housekeeping received accurate checkout information" },
      { id: "readiness-2", label: "Verified priority rooms and beds are being cleaned on schedule" },
      { id: "readiness-3", label: "Physically checked that rooms/beds marked ready are actually ready" },
      { id: "readiness-4", label: "Followed up on delayed rooms or beds" },
      { id: "readiness-5", label: "Coordinated outstanding maintenance issues" },
      { id: "readiness-6", label: "Confirmed reception was informed of room-readiness delays" },
    ],
  },
  {
    gapId: "gap-check-in",
    title: "Check-in Support (1:50 PM – 2:30 PM)",
    checks: [
      { id: "check-in-1", label: "Present at reception during check-in rush" },
      { id: "check-in-2", label: "Supported reception with guest arrivals and queues" },
      { id: "check-in-3", label: "Verified guests received complete check-in information" },
      { id: "check-in-4", label: "Helped resolve room-readiness or guest issues" },
      { id: "check-in-5", label: "Confirmed activities and Puebla were promoted to arriving guests" },
    ],
  },
  {
    gapId: "gap-afternoon-huddle",
    title: "Afternoon Huddle (4:00 PM)",
    team: "Reception, Cleaning, Maintenance & Bar",
    checks: [
      { id: "afternoon-huddle-1", label: "Afternoon huddle completed (10 minutes maximum)" },
      { id: "afternoon-huddle-2", label: "Recognized positive staff performance" },
      { id: "afternoon-huddle-3", label: "Reviewed arrivals, groups, and special occasions" },
      { id: "afternoon-huddle-4", label: "Confirmed outstanding room and bed readiness" },
      { id: "afternoon-huddle-5", label: "Reviewed maintenance and unresolved guest issues" },
      { id: "afternoon-huddle-6", label: "Confirmed common areas and bathrooms are evening-ready" },
      { id: "afternoon-huddle-7", label: "Reviewed Bar readiness, staffing, and stock" },
      { id: "afternoon-huddle-8", label: "Communicated Bar sales target (MX$10,000 before 9 PM)" },
      { id: "afternoon-huddle-9", label: "Reviewed evening activity and event preparations" },
      { id: "afternoon-huddle-10", label: "Assigned owners and deadlines for outstanding issues" },
    ],
  },
  {
    gapId: "gap-bar-activity",
    title: "Bar & Activity Readiness",
    checks: [
      { id: "bar-activity-2", label: "Verified activity setup and materials are ready" },
      { id: "bar-activity-3", label: "Confirmed event space is clean and prepared" },
      { id: "bar-activity-4", label: "Verified reception is actively promoting the activity" },
      { id: "bar-activity-5", label: "Confirmed Bar is prepared for expected guest volume" },
      { id: "bar-activity-6", label: "Communicated groups, birthdays, and special occasions to Bar" },
      { id: "bar-activity-7", label: "Confirmed Bar and reception are coordinating guest engagement" },
      { id: "bar-activity-8", label: "Verified bathrooms and common areas are ready for evening activities" },
    ],
  },
  {
    gapId: "gap-handover",
    title: "End-of-Shift Handover (Before 6:00 PM)",
    checks: [
      { id: "handover-1", label: "Reviewed outstanding guest complaints and operational issues" },
      { id: "handover-2", label: "Verified completion of assigned priorities" },
      { id: "handover-3", label: "Confirmed remaining issues have an owner, next action, and deadline" },
      { id: "handover-4", label: "Followed up on missing birthday and passport information" },
      { id: "handover-5", label: "Documented unresolved maintenance or room-readiness issues" },
      { id: "handover-6", label: "Documented Bar and activity updates" },
      { id: "handover-7", label: "Recorded staff performance or standards concerns" },
      { id: "handover-8", label: "Completed and submitted daily handover" },
    ],
  },
];

export const observations = [
  {
    "id": "morning",
    "label": "Morning observations",
    "time": "10:00 AM – 12:00 PM",
    "prompts": [
      "Where are guests traveling next?",
      "Any guest complaints or compliments?",
      "Feedback from the morning huddle.",
      "Relevant information passed along by the night guard.",
      "Any notable guest conversations or behaviors."
    ]
  },
  {
    "id": "afternoon",
    "label": "Afternoon observations",
    "time": "12:00 PM – 3:00 PM",
    "prompts": [
      "What are guests interested in or talking about?",
      "What are their travel plans?",
      "Were beds ready on time? If not, why?",
      "Did the bar open on time?",
      "Were guests interested in drinking when the bar opened?",
      "Any opportunities to encourage guest engagement or spending?"
    ]
  },
  {
    "id": "closing",
    "label": "Closing observations",
    "time": "3:00 PM – 6:00 PM",
    "prompts": [
      "What did guests do when they returned to the hostel?",
      "Feedback from the afternoon huddle.",
      "Notable conversations between front desk staff and arriving guests.",
      "Were returning guests greeted and engaged?",
      "Were upcoming activities actively promoted?",
      "Any conversations about Puebla, including recommendations, travel plans, or guest interests?"
    ]
  }
];
