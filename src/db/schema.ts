import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// ============================================================================
// 1. MULTI-SCHOOL TENANCY, RBAC & AUTHENTICATION
// ============================================================================

export const schools = pgTable('schools', {
  id: serial('id').primaryKey(),
  code: text('code').notNull().unique(),
  name: text('name').notNull(),
  motto: text('motto'),
  email: text('email'),
  phone: text('phone'),
  address: text('address'),
  logoUrl: text('logo_url'),
  currencyCode: text('currency_code').notNull().default('USD'),
  timezone: text('timezone').notNull().default('UTC'),
  subscriptionPlan: text('subscription_plan').notNull().default('standard'),
  subscriptionStatus: text('subscription_status').notNull().default('active'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const campuses = pgTable(
  'campuses',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    name: text('name').notNull(),
    code: text('code').notNull(),
    address: text('address'),
    phone: text('phone'),
    isPrimary: boolean('is_primary').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('campuses_school_code_uidx').on(t.schoolId, t.code)],
);

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    uid: text('uid').notNull().unique(), // Firebase Auth UID or local demo UID
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    email: text('email').notNull(),
    fullName: text('full_name').notNull(),
    phone: text('phone'),
    passwordHash: text('password_hash'), // Optional scrypt hash for local-mode password auth
    isActive: boolean('is_active').notNull().default(true),
    isDemoAccount: boolean('is_demo_account').notNull().default(false),
    lastLoginAt: timestamp('last_login_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('users_school_email_uidx').on(t.schoolId, t.email),
    index('users_email_idx').on(t.email),
  ],
);

export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  name: text('name').notNull(),
  description: text('description'),
  isSystem: boolean('is_system').notNull().default(true),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const permissions = pgTable('permissions', {
  id: serial('id').primaryKey(),
  key: text('key').notNull().unique(),
  module: text('module').notNull(),
  description: text('description'),
});

export const userRoles = pgTable(
  'user_roles',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
    roleId: integer('role_id').references(() => roles.id, { onDelete: 'cascade' }).notNull(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    assignedAt: timestamp('assigned_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('user_roles_uidx').on(t.userId, t.roleId, t.schoolId)],
);

export const rolePermissions = pgTable(
  'role_permissions',
  {
    id: serial('id').primaryKey(),
    roleId: integer('role_id').references(() => roles.id, { onDelete: 'cascade' }).notNull(),
    permissionId: integer('permission_id').references(() => permissions.id, { onDelete: 'cascade' }).notNull(),
  },
  (t) => [uniqueIndex('role_permissions_uidx').on(t.roleId, t.permissionId)],
);

export const sessions = pgTable(
  'sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
    tokenHash: text('token_hash').notNull().unique(),
    ipAddress: text('ip_address'),
    userAgent: text('user_agent'),
    expiresAt: timestamp('expires_at').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('sessions_user_idx').on(t.userId)],
);

// ============================================================================
// 2. ACADEMIC STRUCTURE & SCHOOL SETTINGS
// ============================================================================

export const academicYears = pgTable(
  'academic_years',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    name: text('name').notNull(), // e.g., 2026-2027
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    isCurrent: boolean('is_current').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('academic_years_school_name_uidx').on(t.schoolId, t.name)],
);

export const terms = pgTable(
  'terms',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    academicYearId: integer('academic_year_id').references(() => academicYears.id, { onDelete: 'restrict' }).notNull(),
    name: text('name').notNull(),
    startDate: text('start_date').notNull(),
    endDate: text('end_date').notNull(),
    isCurrent: boolean('is_current').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('terms_year_name_uidx').on(t.academicYearId, t.name)],
);

export const holidays = pgTable('holidays', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
  academicYearId: integer('academic_year_id').references(() => academicYears.id, { onDelete: 'cascade' }),
  title: text('title').notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  description: text('description'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const gradingScales = pgTable(
  'grading_scales',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    name: text('name').notNull(),
    label: text('label').notNull(), // A, B, C, etc.
    minPercent: integer('min_percent').notNull(),
    maxPercent: integer('max_percent').notNull(),
    gpaPoints: integer('gpa_points').notNull(), // Stored x100 (e.g., 400 = 4.00)
    isPass: boolean('is_pass').notNull().default(true),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('grading_scales_school_name_label_uidx').on(t.schoolId, t.name, t.label)],
);

export const classes = pgTable(
  'classes',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    campusId: integer('campus_id').references(() => campuses.id, { onDelete: 'set null' }),
    academicYearId: integer('academic_year_id').references(() => academicYears.id, { onDelete: 'restrict' }).notNull(),
    name: text('name').notNull(), // Grade 9, Grade 10
    levelOrder: integer('level_order').notNull().default(1),
    capacity: integer('capacity').notNull().default(40),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('classes_year_name_uidx').on(t.academicYearId, t.name)],
);

export const classrooms = pgTable(
  'classrooms',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    campusId: integer('campus_id').references(() => campuses.id, { onDelete: 'set null' }),
    code: text('code').notNull(),
    name: text('name').notNull(),
    building: text('building'),
    capacity: integer('capacity').notNull().default(35),
    roomType: text('room_type').notNull().default('classroom'),
  },
  (t) => [uniqueIndex('classrooms_school_code_uidx').on(t.schoolId, t.code)],
);

export const sections = pgTable(
  'sections',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    classId: integer('class_id').references(() => classes.id, { onDelete: 'restrict' }).notNull(),
    classroomId: integer('classroom_id').references(() => classrooms.id, { onDelete: 'set null' }),
    name: text('name').notNull(), // A, B
    capacity: integer('capacity').notNull().default(35),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('sections_class_name_uidx').on(t.classId, t.name)],
);

export const subjects = pgTable(
  'subjects',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    department: text('department'),
    hasPractical: boolean('has_practical').notNull().default(false),
    credits: integer('credits').notNull().default(1),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('subjects_school_code_uidx').on(t.schoolId, t.code)],
);

// ============================================================================
// 3. PEOPLE: STAFF, STUDENTS, GUARDIANS, ADMISSIONS & ENROLLMENTS
// ============================================================================

export const staff = pgTable(
  'staff',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    campusId: integer('campus_id').references(() => campuses.id, { onDelete: 'set null' }),
    employeeCode: text('employee_code').notNull(),
    fullName: text('full_name').notNull(),
    email: text('email').notNull(),
    phone: text('phone'),
    department: text('department').notNull(),
    designation: text('designation').notNull(),
    contractType: text('contract_type').notNull().default('full_time'),
    hireDate: text('hire_date').notNull(),
    baseSalaryCents: integer('base_salary_cents').notNull().default(0), // Restricted HR field
    leaveBalanceDays: integer('leave_balance_days').notNull().default(18),
    status: text('status').notNull().default('active'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('staff_school_code_uidx').on(t.schoolId, t.employeeCode),
    index('staff_user_idx').on(t.userId),
  ],
);

export const teacherAssignments = pgTable(
  'teacher_assignments',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    staffId: integer('staff_id').references(() => staff.id, { onDelete: 'restrict' }).notNull(),
    sectionId: integer('section_id').references(() => sections.id, { onDelete: 'restrict' }).notNull(),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'restrict' }).notNull(),
    academicYearId: integer('academic_year_id').references(() => academicYears.id, { onDelete: 'restrict' }).notNull(),
    isClassTeacher: boolean('is_class_teacher').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('teacher_assignments_uidx').on(t.staffId, t.sectionId, t.subjectId, t.academicYearId),
    index('teacher_assignments_section_idx').on(t.sectionId),
  ],
);

export const students = pgTable(
  'students',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    admissionNo: text('admission_no').notNull(),
    firstName: text('first_name').notNull(),
    lastName: text('last_name').notNull(),
    dateOfBirth: text('date_of_birth').notNull(),
    gender: text('gender').notNull(),
    email: text('email'),
    phone: text('phone'),
    address: text('address'),
    emergencyContactName: text('emergency_contact_name'),
    emergencyContactPhone: text('emergency_contact_phone'),
    bloodGroup: text('blood_group'),
    status: text('status').notNull().default('active'), // active, transferred, withdrawn, graduated
    admissionDate: text('admission_date').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('students_school_admission_uidx').on(t.schoolId, t.admissionNo),
    index('students_school_status_idx').on(t.schoolId, t.status),
  ],
);

export const guardians = pgTable(
  'guardians',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    fullName: text('full_name').notNull(),
    email: text('email').notNull(),
    phone: text('phone').notNull(),
    occupation: text('occupation'),
    address: text('address'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('guardians_user_idx').on(t.userId)],
);

export const studentGuardians = pgTable(
  'student_guardians',
  {
    id: serial('id').primaryKey(),
    studentId: integer('student_id').references(() => students.id, { onDelete: 'cascade' }).notNull(),
    guardianId: integer('guardian_id').references(() => guardians.id, { onDelete: 'cascade' }).notNull(),
    relationship: text('relationship').notNull(), // Mother, Father, Guardian
    isPrimary: boolean('is_primary').notNull().default(false),
  },
  (t) => [uniqueIndex('student_guardians_uidx').on(t.studentId, t.guardianId)],
);

export const enrollments = pgTable(
  'enrollments',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    studentId: integer('student_id').references(() => students.id, { onDelete: 'restrict' }).notNull(),
    academicYearId: integer('academic_year_id').references(() => academicYears.id, { onDelete: 'restrict' }).notNull(),
    classId: integer('class_id').references(() => classes.id, { onDelete: 'restrict' }).notNull(),
    sectionId: integer('section_id').references(() => sections.id, { onDelete: 'restrict' }).notNull(),
    rollNo: text('roll_no'),
    status: text('status').notNull().default('enrolled'), // enrolled, promoted, transferred, withdrawn, graduated
    enrolledAt: timestamp('enrolled_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('enrollments_student_year_uidx').on(t.studentId, t.academicYearId),
    index('enrollments_section_idx').on(t.sectionId),
  ],
);

export const admissionApplications = pgTable(
  'admission_applications',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    applicationNo: text('application_no').notNull(),
    academicYearId: integer('academic_year_id').references(() => academicYears.id, { onDelete: 'restrict' }).notNull(),
    targetClassId: integer('target_class_id').references(() => classes.id, { onDelete: 'restrict' }).notNull(),
    applicantName: text('applicant_name').notNull(),
    dateOfBirth: text('date_of_birth').notNull(),
    gender: text('gender').notNull(),
    guardianName: text('guardian_name').notNull(),
    guardianEmail: text('guardian_email').notNull(),
    guardianPhone: text('guardian_phone').notNull(),
    previousSchool: text('previous_school'),
    documentsVerified: boolean('documents_verified').notNull().default(false),
    notes: text('notes'),
    status: text('status').notNull().default('submitted'), // submitted, under_review, approved, rejected, enrolled
    enrolledStudentId: integer('enrolled_student_id').references(() => students.id, { onDelete: 'set null' }),
    reviewedByUserId: integer('reviewed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('admissions_school_app_no_uidx').on(t.schoolId, t.applicationNo)],
);

// ============================================================================
// 4. TIMETABLE, ATTENDANCE, LEAVE & LEARNING
// ============================================================================

export const timetableEntries = pgTable(
  'timetable_entries',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    academicYearId: integer('academic_year_id').references(() => academicYears.id, { onDelete: 'restrict' }).notNull(),
    sectionId: integer('section_id').references(() => sections.id, { onDelete: 'restrict' }).notNull(),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'restrict' }).notNull(),
    staffId: integer('staff_id').references(() => staff.id, { onDelete: 'restrict' }).notNull(),
    classroomId: integer('classroom_id').references(() => classrooms.id, { onDelete: 'restrict' }).notNull(),
    dayOfWeek: integer('day_of_week').notNull(), // 1=Mon .. 5=Fri (or 6=Sat)
    periodNo: integer('period_no').notNull(),
    startTime: text('start_time').notNull(), // HH:MM
    endTime: text('end_time').notNull(), // HH:MM
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('timetable_section_slot_uidx').on(t.academicYearId, t.sectionId, t.dayOfWeek, t.periodNo),
    uniqueIndex('timetable_teacher_slot_uidx').on(t.academicYearId, t.staffId, t.dayOfWeek, t.periodNo),
    uniqueIndex('timetable_room_slot_uidx').on(t.academicYearId, t.classroomId, t.dayOfWeek, t.periodNo),
  ],
);

export const attendanceRecords = pgTable(
  'attendance_records',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    studentId: integer('student_id').references(() => students.id, { onDelete: 'restrict' }).notNull(),
    sectionId: integer('section_id').references(() => sections.id, { onDelete: 'restrict' }).notNull(),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'set null' }),
    date: text('date').notNull(), // YYYY-MM-DD
    periodNo: integer('period_no').notNull().default(0), // 0 = daily attendance
    status: text('status').notNull(), // present, absent, late, excused
    remarks: text('remarks'),
    markedByUserId: integer('marked_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('attendance_unique_slot_uidx').on(t.studentId, t.sectionId, t.date, t.periodNo),
    index('attendance_section_date_idx').on(t.sectionId, t.date),
  ],
);

export const staffAttendance = pgTable(
  'staff_attendance',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    staffId: integer('staff_id').references(() => staff.id, { onDelete: 'restrict' }).notNull(),
    date: text('date').notNull(),
    status: text('status').notNull(), // present, absent, late, on_leave
    checkInTime: text('check_in_time'),
    remarks: text('remarks'),
  },
  (t) => [uniqueIndex('staff_attendance_day_uidx').on(t.staffId, t.date)],
);

export const leaveRequests = pgTable('leave_requests', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
  staffId: integer('staff_id').references(() => staff.id, { onDelete: 'restrict' }).notNull(),
  leaveType: text('leave_type').notNull(), // sick, casual, annual, unpaid
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  daysCount: integer('days_count').notNull(),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('pending'), // pending, approved, rejected
  reviewedByUserId: integer('reviewed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  reviewNotes: text('review_notes'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const lessonPlans = pgTable('lesson_plans', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
  sectionId: integer('section_id').references(() => sections.id, { onDelete: 'restrict' }).notNull(),
  subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'restrict' }).notNull(),
  staffId: integer('staff_id').references(() => staff.id, { onDelete: 'restrict' }).notNull(),
  title: text('title').notNull(),
  objectives: text('objectives').notNull(),
  lessonDate: text('lesson_date').notNull(),
  resourcesUrl: text('resources_url'),
  status: text('status').notNull().default('planned'), // planned, completed
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const assignments = pgTable('assignments', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
  sectionId: integer('section_id').references(() => sections.id, { onDelete: 'restrict' }).notNull(),
  subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'restrict' }).notNull(),
  staffId: integer('staff_id').references(() => staff.id, { onDelete: 'restrict' }).notNull(),
  title: text('title').notNull(),
  instructions: text('instructions').notNull(),
  dueDate: text('due_date').notNull(),
  maxMarks: integer('max_marks').notNull().default(100),
  attachmentName: text('attachment_name'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const submissions = pgTable(
  'submissions',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    assignmentId: integer('assignment_id').references(() => assignments.id, { onDelete: 'cascade' }).notNull(),
    studentId: integer('student_id').references(() => students.id, { onDelete: 'restrict' }).notNull(),
    content: text('content').notNull(),
    attachmentName: text('attachment_name'),
    submittedAt: timestamp('submitted_at').defaultNow().notNull(),
    marksAwarded: integer('marks_awarded'),
    feedback: text('feedback'),
    gradedByUserId: integer('graded_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    status: text('status').notNull().default('submitted'), // submitted, graded, late
  },
  (t) => [uniqueIndex('submissions_assignment_student_uidx').on(t.assignmentId, t.studentId)],
);

// ============================================================================
// 5. EXAMS, MARKS & PUBLISHED RESULTS
// ============================================================================

export const exams = pgTable('exams', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
  academicYearId: integer('academic_year_id').references(() => academicYears.id, { onDelete: 'restrict' }).notNull(),
  termId: integer('term_id').references(() => terms.id, { onDelete: 'restrict' }).notNull(),
  name: text('name').notNull(),
  startDate: text('start_date').notNull(),
  endDate: text('end_date').notNull(),
  passPercent: integer('pass_percent').notNull().default(40),
  status: text('status').notNull().default('draft'), // draft, review, published, locked
  publishedAt: timestamp('published_at'),
  publishedByUserId: integer('published_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const examSubjects = pgTable(
  'exam_subjects',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    examId: integer('exam_id').references(() => exams.id, { onDelete: 'cascade' }).notNull(),
    classId: integer('class_id').references(() => classes.id, { onDelete: 'restrict' }).notNull(),
    subjectId: integer('subject_id').references(() => subjects.id, { onDelete: 'restrict' }).notNull(),
    examDate: text('exam_date').notNull(),
    maxTheoryMarks: integer('max_theory_marks').notNull().default(80),
    maxPracticalMarks: integer('max_practical_marks').notNull().default(20),
    weightPercent: integer('weight_percent').notNull().default(100),
  },
  (t) => [uniqueIndex('exam_subjects_uidx').on(t.examId, t.classId, t.subjectId)],
);

export const marks = pgTable(
  'marks',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    examSubjectId: integer('exam_subject_id').references(() => examSubjects.id, { onDelete: 'cascade' }).notNull(),
    studentId: integer('student_id').references(() => students.id, { onDelete: 'restrict' }).notNull(),
    theoryMarks: integer('theory_marks'), // nullable if absent/missing
    practicalMarks: integer('practical_marks'),
    isAbsent: boolean('is_absent').notNull().default(false),
    isRetake: boolean('is_retake').notNull().default(false),
    remarks: text('remarks'),
    enteredByUserId: integer('entered_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('marks_exam_subject_student_uidx').on(t.examSubjectId, t.studentId)],
);

export const publishedResults = pgTable(
  'published_results',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    examId: integer('exam_id').references(() => exams.id, { onDelete: 'cascade' }).notNull(),
    studentId: integer('student_id').references(() => students.id, { onDelete: 'restrict' }).notNull(),
    classId: integer('class_id').references(() => classes.id, { onDelete: 'restrict' }).notNull(),
    totalObtained: integer('total_obtained').notNull(),
    totalPossible: integer('total_possible').notNull(),
    percentage: integer('percentage').notNull(), // x100 (e.g., 8750 = 87.50%)
    gradeLabel: text('grade_label').notNull(),
    gpaPoints: integer('gpa_points').notNull(), // x100
    rankInClass: integer('rank_in_class'),
    isPass: boolean('is_pass').notNull(),
    isLocked: boolean('is_locked').notNull().default(true),
    snapshotJson: jsonb('snapshot_json').notNull(),
    publishedAt: timestamp('published_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('published_results_exam_student_uidx').on(t.examId, t.studentId)],
);

// ============================================================================
// 6. FEES & FINANCE (ALL MONEY STORED AS INTEGER MINOR UNITS / CENTS)
// ============================================================================

export const feeCategories = pgTable(
  'fee_categories',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    name: text('name').notNull(),
    description: text('description'),
    isRecurring: boolean('is_recurring').notNull().default(true),
  },
  (t) => [uniqueIndex('fee_categories_school_name_uidx').on(t.schoolId, t.name)],
);

export const feeStructures = pgTable(
  'fee_structures',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    academicYearId: integer('academic_year_id').references(() => academicYears.id, { onDelete: 'restrict' }).notNull(),
    classId: integer('class_id').references(() => classes.id, { onDelete: 'restrict' }).notNull(),
    feeCategoryId: integer('fee_category_id').references(() => feeCategories.id, { onDelete: 'restrict' }).notNull(),
    amountCents: integer('amount_cents').notNull(),
    frequency: text('frequency').notNull().default('termly'), // monthly, termly, annual, once
    dueDayOfMonth: integer('due_day_of_month').notNull().default(15),
    lateFeeCents: integer('late_fee_cents').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('fee_structures_uidx').on(t.academicYearId, t.classId, t.feeCategoryId)],
);

export const invoices = pgTable(
  'invoices',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    studentId: integer('student_id').references(() => students.id, { onDelete: 'restrict' }).notNull(),
    academicYearId: integer('academic_year_id').references(() => academicYears.id, { onDelete: 'restrict' }).notNull(),
    termId: integer('term_id').references(() => terms.id, { onDelete: 'restrict' }),
    invoiceNo: text('invoice_no').notNull(),
    title: text('title').notNull(),
    periodKey: text('period_key').notNull(), // prevents duplicate invoices per student+period
    issueDate: text('issue_date').notNull(),
    dueDate: text('due_date').notNull(),
    subtotalCents: integer('subtotal_cents').notNull(),
    discountCents: integer('discount_cents').notNull().default(0),
    lateFeeCents: integer('late_fee_cents').notNull().default(0),
    totalCents: integer('total_cents').notNull(),
    paidCents: integer('paid_cents').notNull().default(0),
    balanceCents: integer('balance_cents').notNull(),
    status: text('status').notNull().default('unpaid'), // unpaid, partial, paid, overdue, cancelled
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('invoices_school_no_uidx').on(t.schoolId, t.invoiceNo),
    uniqueIndex('invoices_dedup_uidx').on(t.schoolId, t.studentId, t.periodKey),
    index('invoices_status_idx').on(t.schoolId, t.status),
  ],
);

export const invoiceItems = pgTable('invoice_items', {
  id: serial('id').primaryKey(),
  invoiceId: integer('invoice_id').references(() => invoices.id, { onDelete: 'cascade' }).notNull(),
  feeCategoryId: integer('fee_category_id').references(() => feeCategories.id, { onDelete: 'set null' }),
  description: text('description').notNull(),
  quantity: integer('quantity').notNull().default(1),
  unitAmountCents: integer('unit_amount_cents').notNull(),
  lineTotalCents: integer('line_total_cents').notNull(),
});

export const payments = pgTable(
  'payments',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    studentId: integer('student_id').references(() => students.id, { onDelete: 'restrict' }).notNull(),
    receiptNo: text('receipt_no').notNull(),
    idempotencyKey: text('idempotency_key').notNull(), // prevents duplicate payment recording
    amountCents: integer('amount_cents').notNull(),
    method: text('method').notNull(), // cash, bank_transfer, check, manual_pos
    referenceNo: text('reference_no'),
    paidDate: text('paid_date').notNull(),
    notes: text('notes'),
    recordedByUserId: integer('recorded_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('payments_school_receipt_uidx').on(t.schoolId, t.receiptNo),
    uniqueIndex('payments_idempotency_uidx').on(t.schoolId, t.idempotencyKey),
  ],
);

export const paymentAllocations = pgTable('payment_allocations', {
  id: serial('id').primaryKey(),
  paymentId: integer('payment_id').references(() => payments.id, { onDelete: 'restrict' }).notNull(),
  invoiceId: integer('invoice_id').references(() => invoices.id, { onDelete: 'restrict' }).notNull(),
  allocatedCents: integer('allocated_cents').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const refunds = pgTable('refunds', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
  paymentId: integer('payment_id').references(() => payments.id, { onDelete: 'restrict' }).notNull(),
  invoiceId: integer('invoice_id').references(() => invoices.id, { onDelete: 'restrict' }).notNull(),
  amountCents: integer('amount_cents').notNull(),
  reason: text('reason').notNull(),
  refundedDate: text('refunded_date').notNull(),
  processedByUserId: integer('processed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const expenses = pgTable('expenses', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
  category: text('category').notNull(),
  vendor: text('vendor').notNull(),
  description: text('description').notNull(),
  amountCents: integer('amount_cents').notNull(),
  expenseDate: text('expense_date').notNull(),
  paymentMethod: text('payment_method').notNull(),
  referenceNo: text('reference_no'),
  recordedByUserId: integer('recorded_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ============================================================================
// 7. LIBRARY, TRANSPORT, HR/PAYROLL & INVENTORY
// ============================================================================

export const books = pgTable(
  'books',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    isbn: text('isbn').notNull(),
    title: text('title').notNull(),
    author: text('author').notNull(),
    category: text('category').notNull(),
    publisher: text('publisher'),
    publishedYear: integer('published_year'),
    shelfLocation: text('shelf_location'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('books_school_isbn_uidx').on(t.schoolId, t.isbn)],
);

export const bookCopies = pgTable(
  'book_copies',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    bookId: integer('book_id').references(() => books.id, { onDelete: 'cascade' }).notNull(),
    barcode: text('barcode').notNull(),
    condition: text('condition').notNull().default('good'),
    status: text('status').notNull().default('available'), // available, loaned, reserved, lost
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('book_copies_school_barcode_uidx').on(t.schoolId, t.barcode)],
);

export const loans = pgTable('loans', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
  copyId: integer('copy_id').references(() => bookCopies.id, { onDelete: 'restrict' }).notNull(),
  borrowerUserId: integer('borrower_user_id').references(() => users.id, { onDelete: 'restrict' }),
  studentId: integer('student_id').references(() => students.id, { onDelete: 'restrict' }),
  staffId: integer('staff_id').references(() => staff.id, { onDelete: 'restrict' }),
  issuedDate: text('issued_date').notNull(),
  dueDate: text('due_date').notNull(),
  returnedDate: text('returned_date'),
  status: text('status').notNull().default('active'), // active, returned, overdue
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const fines = pgTable('fines', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
  loanId: integer('loan_id').references(() => loans.id, { onDelete: 'restrict' }).notNull(),
  amountCents: integer('amount_cents').notNull(),
  reason: text('reason').notNull(),
  status: text('status').notNull().default('unpaid'), // unpaid, paid, waived
  paidDate: text('paid_date'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const drivers = pgTable(
  'drivers',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    fullName: text('full_name').notNull(),
    licenseNo: text('license_no').notNull(),
    phone: text('phone').notNull(),
    status: text('status').notNull().default('active'),
  },
  (t) => [uniqueIndex('drivers_school_license_uidx').on(t.schoolId, t.licenseNo)],
);

export const transportRoutes = pgTable(
  'transport_routes',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    code: text('code').notNull(),
    name: text('name').notNull(),
    stopsJson: jsonb('stops_json').notNull(), // string[]
    monthlyFeeCents: integer('monthly_fee_cents').notNull().default(0),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('transport_routes_school_code_uidx').on(t.schoolId, t.code)],
);

export const vehicles = pgTable(
  'vehicles',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    routeId: integer('route_id').references(() => transportRoutes.id, { onDelete: 'set null' }),
    driverId: integer('driver_id').references(() => drivers.id, { onDelete: 'set null' }),
    registrationNo: text('registration_no').notNull(),
    model: text('model').notNull(),
    capacity: integer('capacity').notNull(),
    status: text('status').notNull().default('active'),
  },
  (t) => [uniqueIndex('vehicles_school_reg_uidx').on(t.schoolId, t.registrationNo)],
);

export const transportAssignments = pgTable(
  'transport_assignments',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    studentId: integer('student_id').references(() => students.id, { onDelete: 'restrict' }).notNull(),
    routeId: integer('route_id').references(() => transportRoutes.id, { onDelete: 'restrict' }).notNull(),
    stopName: text('stop_name').notNull(),
    status: text('status').notNull().default('active'),
    assignedAt: timestamp('assigned_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('transport_assignments_student_uidx').on(t.studentId)],
);

export const payrollRecords = pgTable(
  'payroll_records',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    staffId: integer('staff_id').references(() => staff.id, { onDelete: 'restrict' }).notNull(),
    periodMonth: text('period_month').notNull(), // YYYY-MM
    baseSalaryCents: integer('base_salary_cents').notNull(),
    allowancesCents: integer('allowances_cents').notNull().default(0),
    deductionsCents: integer('deductions_cents').notNull().default(0),
    netPayCents: integer('net_pay_cents').notNull(),
    status: text('status').notNull().default('draft'), // draft, approved, paid
    paidDate: text('paid_date'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('payroll_staff_month_uidx').on(t.staffId, t.periodMonth)],
);

export const assets = pgTable(
  'assets',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    assetCode: text('asset_code').notNull(),
    name: text('name').notNull(),
    category: text('category').notNull(),
    quantity: integer('quantity').notNull().default(0),
    minThreshold: integer('min_threshold').notNull().default(5),
    location: text('location'),
    condition: text('condition').notNull().default('good'),
    unitValueCents: integer('unit_value_cents').notNull().default(0),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('assets_school_code_uidx').on(t.schoolId, t.assetCode)],
);

export const stockMovements = pgTable('stock_movements', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
  assetId: integer('asset_id').references(() => assets.id, { onDelete: 'restrict' }).notNull(),
  movementType: text('movement_type').notNull(), // in, out, allocation, maintenance
  quantityDelta: integer('quantity_delta').notNull(),
  notes: text('notes'),
  recordedByUserId: integer('recorded_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

// ============================================================================
// 8. COMMUNICATION, EVENTS, FILES & AUDIT LOGS
// ============================================================================

export const announcements = pgTable('announcements', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
  title: text('title').notNull(),
  body: text('body').notNull(),
  targetRole: text('target_role').notNull().default('all'), // all, teacher, student, parent, staff
  priority: text('priority').notNull().default('normal'), // normal, important, urgent
  publishedByUserId: integer('published_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  publishedAt: timestamp('published_at').defaultNow().notNull(),
});

export const conversations = pgTable('conversations', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
  subject: text('subject').notNull(),
  participantOneUserId: integer('participant_one_user_id').references(() => users.id, { onDelete: 'restrict' }).notNull(),
  participantTwoUserId: integer('participant_two_user_id').references(() => users.id, { onDelete: 'restrict' }).notNull(),
  studentId: integer('student_id').references(() => students.id, { onDelete: 'set null' }),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const messages = pgTable('messages', {
  id: serial('id').primaryKey(),
  conversationId: integer('conversation_id').references(() => conversations.id, { onDelete: 'cascade' }).notNull(),
  senderUserId: integer('sender_user_id').references(() => users.id, { onDelete: 'restrict' }).notNull(),
  body: text('body').notNull(),
  sentAt: timestamp('sent_at').defaultNow().notNull(),
});

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'cascade' }).notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    linkPath: text('link_path'),
    isRead: boolean('is_read').notNull().default(false),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('notifications_user_read_idx').on(t.userId, t.isRead)],
);

export const events = pgTable('events', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
  title: text('title').notNull(),
  eventType: text('event_type').notNull().default('school_event'), // school_event, ptm, exam, holiday
  eventDate: text('event_date').notNull(),
  startTime: text('start_time'),
  endTime: text('end_time'),
  location: text('location'),
  description: text('description'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const appointments = pgTable('appointments', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
  eventId: integer('event_id').references(() => events.id, { onDelete: 'set null' }),
  guardianUserId: integer('guardian_user_id').references(() => users.id, { onDelete: 'restrict' }).notNull(),
  staffId: integer('staff_id').references(() => staff.id, { onDelete: 'restrict' }).notNull(),
  studentId: integer('student_id').references(() => students.id, { onDelete: 'restrict' }).notNull(),
  appointmentDate: text('appointment_date').notNull(),
  timeSlot: text('time_slot').notNull(),
  reason: text('reason'),
  status: text('status').notNull().default('booked'), // booked, completed, cancelled
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const uploadedFiles = pgTable('uploaded_files', {
  id: serial('id').primaryKey(),
  schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
  uploadedByUserId: integer('uploaded_by_user_id').references(() => users.id, { onDelete: 'set null' }),
  entityType: text('entity_type').notNull(), // student, admission, assignment, submission
  entityId: integer('entity_id').notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull(),
  sizeBytes: integer('size_bytes').notNull(),
  storagePath: text('storage_path').notNull(),
  createdAt: timestamp('created_at').defaultNow().notNull(),
});

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }),
    actorUserId: integer('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    action: text('action').notNull(),
    entityType: text('entity_type').notNull(),
    entityId: text('entity_id'),
    summary: text('summary').notNull(),
    metadataJson: jsonb('metadata_json'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('audit_logs_school_created_idx').on(t.schoolId, t.createdAt)],
);

// ============================================================================
// 9. AI INTELLIGENCE TARGETS & HUMAN-IN-THE-LOOP DRAFTS
// ============================================================================

export const collectionTargets = pgTable(
  'collection_targets',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    academicYearId: integer('academic_year_id').references(() => academicYears.id, { onDelete: 'restrict' }).notNull(),
    periodKey: text('period_key').notNull(), // e.g., 2026-T1-CORE or 2026-09
    targetCents: integer('target_cents').notNull(),
    label: text('label').notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [uniqueIndex('collection_targets_school_period_uidx').on(t.schoolId, t.periodKey)],
);

export const aiActionDrafts = pgTable(
  'ai_action_drafts',
  {
    id: serial('id').primaryKey(),
    schoolId: integer('school_id').references(() => schools.id, { onDelete: 'restrict' }).notNull(),
    draftType: text('draft_type').notNull(), // fee_reminder, academic_support_note
    studentId: integer('student_id').references(() => students.id, { onDelete: 'cascade' }),
    invoiceId: integer('invoice_id').references(() => invoices.id, { onDelete: 'set null' }),
    channel: text('channel').notNull().default('in_app'), // in_app, email_draft
    language: text('language').notNull().default('en'), // en, ur
    subject: text('subject').notNull(),
    body: text('body').notNull(),
    status: text('status').notNull().default('pending'), // pending, approved, rejected
    createdByUserId: integer('created_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    reviewedByUserId: integer('reviewed_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    reviewedAt: timestamp('reviewed_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (t) => [index('ai_action_drafts_school_status_idx').on(t.schoolId, t.status)],
);
