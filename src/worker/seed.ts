import { hueFor, id } from './db'
import type { FollowUpChannel, LeadPriority, LeadStage } from '../shared/types'

const DAY = 86_400_000

// Demo data for LeadPilot AI. Every institute, student and phone number here
// is fictional; nothing leaves the workspace.
export const DEMO_INSTITUTE = 'Sunrise Academy'

const counsellors = [
  { name: 'Ananya Sharma', role: 'Senior Counsellor', target: 40, email: 'ananya@sunriseacademy.in', phone: '+91 98220 11001' },
  { name: 'Rohit Verma', role: 'Counsellor', target: 35, email: 'rohit@sunriseacademy.in', phone: '+91 98220 11002' },
  { name: 'Priya Nair', role: 'Counsellor', target: 30, email: 'priya@sunriseacademy.in', phone: '+91 98220 11003' },
  { name: 'Imran Qureshi', role: 'Admissions Head', target: 25, email: 'imran@sunriseacademy.in', phone: '+91 98220 11004' },
  { name: 'Sneha Kulkarni', role: 'Counsellor', target: 30, email: 'sneha@sunriseacademy.in', phone: '+91 98220 11005' },
]

// student, parent, city, grade, exam, course, source, stage, counsellor, priority, fee, createdDaysAgo, lastContactDaysAgo
const leads: Array<
  [string, string, string, string, string, string, string, LeadStage, number, LeadPriority, number, number, number | null]
> = [
  ['Aarav Deshpande', 'Sandeep Deshpande', 'Pune', 'Class 12', 'JEE', 'JEE Advanced 2-Year', 'Google Ads', 'interested', 0, 'high', 145000, 2, 1],
  ['Isha Kulkarni', 'Meera Kulkarni', 'Pune', 'Class 11', 'NEET', 'NEET 2-Year Foundation', 'Instagram', 'new', 1, 'medium', 132000, 0, null],
  ['Rohan Patil', 'Vikas Patil', 'Nashik', 'Class 12 (passed)', 'NEET', 'NEET Repeater Batch', 'Referral', 'demo_completed', 0, 'high', 158000, 5, 1],
  ['Sneha Joshi', 'Anil Joshi', 'Thane', 'Class 10', 'Foundation', 'Foundation (Class 8–10)', 'School Visit', 'contacted', 2, 'low', 68000, 8, 3],
  ['Kabir Sheikh', 'Farida Sheikh', 'Mumbai', 'Class 12', 'JEE', 'JEE Main Intensive', 'Walk-in', 'converted', 3, 'high', 98000, 26, 12],
  ['Ananya Iyer', 'Ramesh Iyer', 'Pune', 'Class 12', 'NEET', 'NEET 1-Year Dropper', 'Website', 'interested', 4, 'medium', 142000, 11, 2],
  ['Vivaan Mehta', 'Nilesh Mehta', 'Nagpur', 'Class 11', 'JEE', 'JEE Advanced 2-Year', 'Instagram', 'lost', 1, 'low', 145000, 34, 20],
  ['Diya Pawar', 'Sunita Pawar', 'Pimpri', 'Class 12', 'MHT-CET', 'MHT-CET Crash Course', 'WhatsApp', 'contacted', 2, 'medium', 45000, 3, 1],
  ['Arjun Rao', 'Suresh Rao', 'Pune', 'Class 12 (passed)', 'JEE', 'JEE Repeater Batch', 'Google Ads', 'demo_scheduled', 0, 'high', 152000, 9, 4],
  ['Meher Gill', 'Harpreet Gill', 'Mumbai', 'Class 12', 'CUET', 'CUET Humanities', 'Newspaper Ad', 'new', 4, 'low', 72000, 1, null],
  ['Aditya Bhosale', 'Manoj Bhosale', 'Kolhapur', 'Class 10', 'Foundation', 'Foundation (Class 8–10)', 'Referral', 'converted', 1, 'medium', 68000, 41, 30],
  ['Sara Khan', 'Imtiaz Khan', 'Pune', 'Class 12', 'NEET', 'NEET 1-Year Dropper', 'Instagram', 'interested', 3, 'high', 142000, 14, 5],
  ['Nikhil Jadhav', 'Prakash Jadhav', 'Satara', 'Class 12', 'MHT-CET', 'MHT-CET Crash Course', 'School Visit', 'contacted', 2, 'low', 45000, 6, 2],
  ['Riya Shah', 'Paresh Shah', 'Mumbai', 'Class 11', 'NEET', 'NEET 2-Year Foundation', 'Website', 'demo_scheduled', 4, 'medium', 132000, 13, 6],
  ['Krishna Naik', 'Gopal Naik', 'Nashik', 'Class 12 (passed)', 'JEE', 'JEE Repeater Batch', 'Google Ads', 'lost', 0, 'medium', 152000, 48, 35],
  ['Tanvi More', 'Sanjay More', 'Pune', 'Class 11', 'Foundation', 'Foundation (Class 8–10)', 'Walk-in', 'converted', 2, 'medium', 68000, 53, 40],
  ['Yash Gupta', 'Deepak Gupta', 'Thane', 'Class 12', 'JEE', 'JEE Main Intensive', 'Instagram', 'contacted', 1, 'medium', 98000, 4, 2],
  ['Pooja Reddy', 'Lakshmi Reddy', 'Pune', 'Class 12', 'NEET', 'NEET Repeater Batch', 'Referral', 'follow_up', 0, 'high', 158000, 7, 3],
  ['Devansh Chavan', 'Rahul Chavan', 'Pimpri', 'Class 10', 'Foundation', 'Foundation (Class 8–10)', 'WhatsApp', 'new', 4, 'low', 68000, 1, null],
  ['Mira Fernandes', 'Joaquim Fernandes', 'Mumbai', 'Class 12', 'CUET', 'CUET Humanities', 'Website', 'converted', 3, 'medium', 72000, 62, 50],
  ['Omkar Shinde', 'Dattatray Shinde', 'Pune', 'Class 12 (passed)', 'JEE', 'JEE Advanced 2-Year', 'Google Ads', 'demo_completed', 2, 'high', 145000, 16, 2],
  ['Zoya Ansari', 'Nadeem Ansari', 'Aurangabad', 'Class 12', 'NEET', 'NEET 1-Year Dropper', 'Newspaper Ad', 'lost', 1, 'low', 142000, 57, 44],
  ['Ved Kulkarni', 'Ashok Kulkarni', 'Pune', 'Class 11', 'JEE', 'JEE Advanced 2-Year', 'Referral', 'converted', 0, 'high', 145000, 70, 55],
  ['Aisha Sheikh', 'Rafiq Sheikh', 'Mumbai', 'Class 12', 'MHT-CET', 'MHT-CET Crash Course', 'Instagram', 'contacted', 4, 'medium', 45000, 5, 1],
  ['Harsh Vardhan', 'Rajesh Vardhan', 'Nagpur', 'Class 12', 'JEE', 'JEE Main Intensive', 'School Visit', 'follow_up', 1, 'medium', 98000, 10, 4],
  ['Nandini Rao', 'Sudha Rao', 'Pune', 'Class 12', 'NEET', 'NEET Repeater Batch', 'Walk-in', 'converted', 3, 'high', 158000, 44, 30],
  ['Shaurya Jain', 'Vinod Jain', 'Thane', 'Class 11', 'Foundation', 'Foundation (Class 8–10)', 'Google Ads', 'new', 2, 'low', 68000, 2, null],
  ['Pari Deshmukh', 'Amit Deshmukh', 'Pune', 'Class 12', 'NEET', 'NEET 1-Year Dropper', 'Website', 'demo_scheduled', 0, 'high', 142000, 18, 3],
  ['Ritvik Menon', 'Suresh Menon', 'Kolhapur', 'Class 12 (passed)', 'JEE', 'JEE Repeater Batch', 'Referral', 'interested', 1, 'medium', 152000, 12, 5],
  ['Saanvi Bhatt', 'Hardik Bhatt', 'Pune', 'Class 12', 'CUET', 'CUET Humanities', 'Instagram', 'contacted', 4, 'low', 72000, 6, 2],
  ['Tanish Gupta', 'Mohit Gupta', 'Nashik', 'Class 11', 'JEE', 'JEE Advanced 2-Year', 'Newspaper Ad', 'lost', 2, 'low', 145000, 39, 25],
  ['Ira Sathe', 'Sachin Sathe', 'Pune', 'Class 12', 'NEET', 'NEET Repeater Batch', 'WhatsApp', 'converted', 0, 'high', 158000, 36, 20],
]

// counsellor notes recorded against leads
const noteSeeds: Array<[number, 'note' | 'call' | 'whatsapp' | 'email', string, number]> = [
  [0, 'call', 'Discussed the 2-year JEE programme. Parents want a demo class before deciding. Strong fit.', 1],
  [0, 'whatsapp', 'Shared the batch timetable and scholarship form on WhatsApp.', 0.5],
  [2, 'call', 'Scored 82 percentile in NEET. Interested in the repeater batch, demo booked for Saturday.', 1],
  [2, 'note', 'Father asked about hostel facility and mess charges.', 3],
  [5, 'call', 'Wants to compare with two other institutes. Fee is the main concern; offered 3-installment plan.', 2],
  [7, 'whatsapp', 'Sent MHT-CET crash course details. Student will confirm after board exams.', 1],
  [8, 'call', 'Demo class attended. Very positive feedback, following up on admission formalities.', 4],
  [4, 'note', 'Admission confirmed. Fee paid via UPI, receipt shared.', 12],
  [11, 'call', 'Parent prefers a weekend batch. Shared weekend timetable.', 5],
  [13, 'call', 'Demo scheduled for Sunday 11 AM. Parent will attend with student.', 6],
  [17, 'whatsapp', 'Shared NEET repeater batch brochure and result highlights.', 3],
  [20, 'call', 'Demo rescheduled from Tuesday to Friday; student had a school exam.', 2],
  [23, 'note', 'Enrolled in JEE Advanced 2-Year. Sibling is an alumni — referral credited.', 55],
  [27, 'call', 'Discussed fee structure and sibling discount. Needs one more discussion at home.', 3],
]

// lead index, channel, note, due offset (days, negative = overdue), done
const followUpSeeds: Array<[number, FollowUpChannel, string, number, boolean]> = [
  [0, 'call', 'Confirm demo class slot for Saturday', 1, false],
  [1, 'call', 'First call — understand NEET preparation level', 0, false],
  [2, 'in_person', 'Demo class at 11 AM followed by parent discussion', 2, false],
  [3, 'whatsapp', 'Share foundation batch brochure', -2, false],
  [5, 'call', 'Follow up after fee comparison with family', -1, false],
  [7, 'whatsapp', 'Confirm crash course seat after board exams', 3, false],
  [8, 'call', 'Collect admission documents after demo', 4, false],
  [9, 'call', 'First call to parent about CUET programme', 1, false],
  [11, 'call', 'Discuss installment plan with parents', -3, false],
  [12, 'whatsapp', 'Send MHT-CET crash course schedule', 2, false],
  [13, 'in_person', 'Campus visit and demo class', 5, false],
  [16, 'call', 'Second call after Instagram enquiry', -1, false],
  [17, 'call', 'Confirm NEET repeater batch interest', 3, false],
  [20, 'in_person', 'Demo class for JEE Advanced batch', 1, false],
  [22, 'email', 'Share fee receipt and welcome kit details', 6, false],
  [25, 'call', 'Check if parents reviewed the fee structure', -4, false],
  [27, 'in_person', 'Parent meeting to finalise admission', 0, false],
  [28, 'call', 'Follow up on scholarship test result', 2, false],
  [4, 'call', 'Admission formalities completed', -12, true],
  [10, 'call', 'Fee payment confirmed', -30, true],
  [15, 'call', 'Enrolled in foundation batch', -40, true],
  [19, 'whatsapp', 'Welcome message and batch details shared', -50, true],
]

const kbEntries: Array<[string, string, string]> = [
  [
    'Fees',
    'What is the fee for the two-year JEE programme?',
    'The two-year JEE Advanced programme for Class 11 students is ₹1,45,000 per year, which includes classroom coaching, study material, weekly tests and doubt-clearing sessions. The Class 12 one-year intensive is ₹98,000. Fees can be paid in up to three installments; the first installment is due at admission.',
  ],
  [
    'Fees',
    'Do you offer installment or EMI options?',
    'Yes. All programmes can be paid in up to three interest-free installments: 50% at admission, 30% before the second term and 20% before the final term. An annual-payment discount of 5% is available at admission.',
  ],
  [
    'Scholarships',
    'Is there a scholarship for students with good board marks?',
    'Students scoring 90% or above in Class 10 or Class 12 board exams receive a 20% merit scholarship. Students with 80–89% receive 10%. Scholarship tests are held on the first and third Sunday of every month, and a separate need-based concession of up to 15% is available on request with income proof.',
  ],
  [
    'Batches',
    'What are the batch timings?',
    'Weekday batches run 7:00–9:00 AM and 4:00–6:30 PM. Weekend batches run Saturday and Sunday, 9:00 AM–1:00 PM. Each batch has a maximum of 30 students, and students can attend a replacement class in another batch if they miss one.',
  ],
  [
    'Demo',
    'Can my child attend a demo class before joining?',
    'Yes. Two free demo classes are offered for every programme. Demo slots are Saturday 11:00 AM and Sunday 11:00 AM, subject to seat availability. The counselling team confirms the slot by phone or WhatsApp within one working day of the request.',
  ],
  [
    'Admission',
    'What is the admission process?',
    'The process is: enquiry and counselling call, a free demo class, a diagnostic test to place the student in the right batch, document verification, and fee payment. Admission is confirmed once the first installment is received and the student ID is issued.',
  ],
  [
    'Admission',
    'Which documents are required at admission?',
    'Please bring the student\'s Class 10 marksheet, Aadhaar card, four passport-size photographs, the parent or guardian\'s ID proof, and the previous school or college ID. Original documents are verified and returned the same day.',
  ],
  [
    'Hostel',
    'Do you provide hostel accommodation?',
    'Yes. Separate boys\' and girls\' hostels are available within 2 km of the campus with twin-sharing rooms, mess facility, Wi-Fi and a resident warden. Hostel fees are ₹8,500 per month including meals, and the security deposit is ₹10,000 (refundable).',
  ],
  [
    'Results',
    'How have your students performed in JEE and NEET?',
    'In the most recent cycle, 38 students scored above the 95th percentile in JEE Main, 24 students cleared NEET with a government-college cutoff score, and the average batch improvement in mock-test scores was 22%. Detailed topper lists are shared during counselling.',
  ],
  [
    'Faculty',
    'Who teaches the NEET biology batch?',
    'The NEET biology batch is led by Dr. Kavita Menon (M.Sc., Ph.D.), who has 14 years of teaching experience, supported by two subject mentors for doubt clearing. Physics and chemistry are taught by the same faculty as the JEE programme.',
  ],
  [
    'Refunds',
    'What is the refund policy if we withdraw?',
    'Full refund of tuition fees is available if withdrawal is requested within 7 days of admission and before the third class. After that, fees are refunded on a pro-rata basis for unattended months, minus a ₹5,000 administrative charge. Hostel deposits are always refundable.',
  ],
  [
    'Tests',
    'How often are tests conducted?',
    'Chapter tests are held every fortnight, full-syllabus mock tests every month, and national-level benchmark tests once a term. Every test includes a one-to-one performance review with the student\'s mentor, and parents receive a monthly progress report.',
  ],
  [
    'Contact',
    'What are the institute timings and address?',
    'The counselling office is open Monday to Saturday, 9:00 AM–7:00 PM, and Sunday 10:00 AM–2:00 PM. Sunrise Academy is at 3rd Floor, Ganesh Plaza, FC Road, Pune 411004. Call +91 20 4000 1200 or WhatsApp +91 98220 11000.',
  ],
  [
    'Batches',
    'Can we switch batches after joining?',
    'Yes. A batch change is allowed once per term at no cost if seats are available, for reasons such as school timings or a change in the student\'s preparation level. Requests are made to the academic coordinator and confirmed within three working days.',
  ],
]

const waTemplates: Array<[string, string, string]> = [
  [
    'Enquiry follow-up',
    'UTILITY',
    'Hello {{parent_name}}, thank you for enquiring about the {{course}} at Sunrise Academy. Our counsellor {{counsellor_name}} would be happy to answer your questions. Would a call today at {{time}} work for you?',
  ],
  [
    'Demo confirmation',
    'UTILITY',
    'Hi {{student_name}}, your free demo class is confirmed for {{demo_date}} at {{demo_time}}. Please arrive 10 minutes early at Ganesh Plaza, FC Road. Reply RESCHEDULE if you need a different slot.',
  ],
  [
    'Fee reminder',
    'UTILITY',
    'Dear {{parent_name}}, a gentle reminder that the next installment for {{student_name}}\'s {{course}} programme is due on {{due_date}}. You can pay at the counselling office or request a payment link. — Sunrise Academy',
  ],
  [
    'Welcome message',
    'UTILITY',
    'Welcome to Sunrise Academy, {{student_name}}! Your batch starts on {{batch_date}}. Please carry your student ID and notebook. For anything at all, message us here. — Team Sunrise',
  ],
]

export async function seedWorkspace(db: D1Database, owner: string) {
  const t = Date.now()
  const statements: D1PreparedStatement[] = []

  const demoCourses: Array<[string, number, string]> = [
    ['JEE Advanced 2-Year', 145000, 'Mon–Sat 4:00–6:30 PM'],
    ['JEE Main Intensive', 98000, 'Mon–Sat 7:00–9:00 AM'],
    ['JEE Repeater Batch', 152000, 'Mon–Sat 2:00–5:00 PM'],
    ['NEET 2-Year Foundation', 132000, 'Mon–Sat 4:00–6:30 PM'],
    ['NEET 1-Year Dropper', 142000, 'Mon–Sat 7:00–9:30 AM'],
    ['NEET Repeater Batch', 158000, 'Mon–Sat 7:00–9:00 AM'],
    ['Foundation (Class 8–10)', 68000, 'Mon–Sat 4:00–6:00 PM'],
    ['MHT-CET Crash Course', 45000, 'Mon–Sat 9:00 AM–12:00 PM'],
    ['CUET Humanities', 72000, 'Mon–Sat 11:00 AM–1:30 PM'],
  ]
  const courseIdsByName = new Map<string, string>()
  demoCourses.forEach(([name, fee, timings]) => {
    const courseId = id()
    courseIdsByName.set(name, courseId)
    statements.push(
      db
        .prepare(`INSERT INTO courses (id, workspace_id, name, fee, active, batch_timings, notes, created_at, updated_at) VALUES (?, ?, ?, ?, 1, ?, NULL, ?, ?)`)
        .bind(courseId, owner, name, fee, timings, t - 30 * DAY, t - 30 * DAY),
    )
  })

  const counsellorIds = counsellors.map(() => id())
  counsellors.forEach((c, i) => {
    statements.push(
      db
        .prepare(
          `INSERT INTO counsellors (id, workspace_id, name, email, phone, role, target, hue, active, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, 1, ?)`,
        )
        .bind(counsellorIds[i], owner, c.name, c.email, c.phone, c.role, c.target, hueFor(c.name), t - (180 - i * 8) * DAY),
    )
  })

  const leadIds = leads.map(() => id())
  leads.forEach(([student, parent, city, grade, exam, course, source, stage, counsellor, priority, fee, createdDaysAgo, lastContactDaysAgo], i) => {
    const createdAt = t - createdDaysAgo * DAY - (i % 6) * 3_600_000
    const lastContact = lastContactDaysAgo === null ? null : t - lastContactDaysAgo * DAY
    const convertedAt = stage === 'converted' ? createdAt + Math.min(createdDaysAgo, 9) * DAY : null
    // Demo leads carry a recorded WhatsApp opt-in; a couple explicitly opted out.
    const waConsent = i === 6 || i === 21 ? 0 : 1
    statements.push(
      db
        .prepare(
          `INSERT INTO leads (id, workspace_id, student_name, parent_name, phone, email, city, grade, exam, course, course_id, source, stage, counsellor_id, priority, notes, fee_value, wa_consent, follow_up_at, last_contact_at, converted_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?, ?, NULL, ?, ?, ?, ?)`,
        )
        .bind(
          leadIds[i],
          owner,
          student,
          parent,
          `+91 98220 ${String(20000 + i * 137).slice(-5)}`,
          `${student.toLowerCase().replace(/[^a-z]+/g, '.')}@example.com`,
          city,
          grade,
          exam,
          course,
          courseIdsByName.get(course) ?? null,
          source,
          stage,
          counsellorIds[counsellor],
          priority,
          fee,
          waConsent,
          lastContact,
          convertedAt,
          createdAt,
          lastContact ?? createdAt,
        ),
    )
    statements.push(
      db
        .prepare(`INSERT INTO lead_notes (id, workspace_id, lead_id, kind, body, counsellor_id, created_at) VALUES (?, ?, ?, 'created', ?, ?, ?)`)
        .bind(id(), owner, leadIds[i], `Enquiry received via ${source}`, counsellorIds[counsellor], createdAt),
    )
  })

  noteSeeds.forEach(([leadIndex, kind, body, daysAgo]) => {
    statements.push(
      db
        .prepare(`INSERT INTO lead_notes (id, workspace_id, lead_id, kind, body, counsellor_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .bind(id(), owner, leadIds[leadIndex], kind, body, leads[leadIndex][8] >= 0 ? counsellorIds[leads[leadIndex][8]] : null, t - daysAgo * DAY),
    )
  })

  const followUpByLead = new Map<number, number>()
  followUpSeeds.forEach(([leadIndex, channel, note, dueOffset, done], i) => {
    const dueAt = t + dueOffset * DAY + (i % 4) * 3_600_000
    const doneAt = done ? dueAt - 2 * 3_600_000 : null
    statements.push(
      db
        .prepare(`INSERT INTO followups (id, workspace_id, lead_id, counsellor_id, channel, note, due_at, done_at, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`)
        .bind(id(), owner, leadIds[leadIndex], counsellorIds[leads[leadIndex][8]], channel, note, dueAt, doneAt, dueAt - 3 * DAY),
    )
    if (!done) {
      const existing = followUpByLead.get(leadIndex)
      if (existing === undefined || dueAt < existing) followUpByLead.set(leadIndex, dueAt)
    }
  })
  followUpByLead.forEach((dueAt, leadIndex) => {
    statements.push(db.prepare(`UPDATE leads SET follow_up_at = ? WHERE workspace_id = ? AND id = ?`).bind(dueAt, owner, leadIds[leadIndex]))
  })

  kbEntries.forEach(([category, question, answer]) => {
    statements.push(
      db
        .prepare(`INSERT INTO kb_entries (id, workspace_id, category, question, answer, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?)`)
        .bind(id(), owner, category, question, answer, t - 30 * DAY, t - 30 * DAY),
    )
  })

  waTemplates.forEach(([name, category, body]) => {
    statements.push(
      db.prepare(`INSERT INTO wa_templates (id, workspace_id, name, category, body, created_at) VALUES (?, ?, ?, ?, ?, ?)`).bind(id(), owner, name, category, body, t - 20 * DAY),
    )
  })

  // One message sits in the outbox so the "not sent" state is visible.
  statements.push(
    db
      .prepare(`INSERT INTO wa_queue (id, workspace_id, lead_id, body, status, created_at) VALUES (?, ?, ?, ?, 'queued', ?)`)
      .bind(
        id(),
        owner,
        leadIds[2],
        `Hi Rohan, your free demo class is confirmed for Saturday at 11:00 AM. Please arrive 10 minutes early at Ganesh Plaza, FC Road.`,
        t - 2 * 3_600_000,
      ),
  )

  statements.push(db.prepare(`UPDATE workspaces SET seeded_at = ?, mode = 'demo' WHERE workspace_id = ?`).bind(t, owner))
  // D1 batches are limited in size; chunk to stay well under the limit.
  for (let i = 0; i < statements.length; i += 35) await db.batch(statements.slice(i, i + 35))
}

export async function clearWorkspace(db: D1Database, owner: string) {
  await db.batch(
    // Children before parents: the schema uses RESTRICT on optional links, so a
    // parent delete only succeeds once nothing references it.
    ['followups', 'lead_notes', 'wa_queue', 'leads', 'counsellors', 'courses', 'kb_entries', 'wa_templates', 'activities', 'files', 'tasks', 'deals', 'contacts', 'companies'].map((table) =>
      db.prepare(`DELETE FROM ${table} WHERE workspace_id = ?`).bind(owner),
    ),
  )
  await db.prepare(`UPDATE workspaces SET seeded_at = NULL, mode = 'real' WHERE workspace_id = ?`).bind(owner).run()
}
