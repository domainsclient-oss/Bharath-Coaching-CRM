/** Ready-made WhatsApp messages, shared by the broadcast and scheduled-message screens. */
export const WHATSAPP_TEMPLATES = [
  { id: 'T1', name: 'Fee Reminder',          body: 'Dear Parent, fees for {name} ({class}) are due. Please pay at your earliest. Contact us at our center for details. Thank you.' },
  { id: 'T2', name: 'Exam Notification',      body: 'Dear Parent, the upcoming exam schedule for {name} has been published. Please login to the portal to view the timetable. Best wishes.' },
  { id: 'T3', name: 'Holiday Announcement',   body: 'Dear Parent, we would like to inform you that there will be a holiday on account of a special occasion. Classes will resume as normal thereafter.' },
  { id: 'T4', name: 'Result Published',       body: 'Dear Parent, the exam results for {name} have been published. Please visit the center or login to the student portal to view the marks.' },
  { id: 'T5', name: 'General Notice',         body: 'Dear Parent, this is an important notice from Bharath Academy. Please check the notice board or contact us for details.' },
];

/** Value used in template pickers for a message typed by hand. */
export const CUSTOM_TEMPLATE = "custom";
