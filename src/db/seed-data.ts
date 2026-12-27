import { eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  academicYears,
  admissionApplications,
  announcements,
  appointments,
  assets,
  assignments,
  attendanceRecords,
  auditLogs,
  bookCopies,
  books,
  campuses,
  classes,
  classrooms,
  conversations,
  drivers,
  enrollments,
  events,
  exams,
  examSubjects,
  expenses,
  feeCategories,
  feeStructures,
  fines,
  gradingScales,
  guardians,
  holidays,
  invoiceItems,
  invoices,
  leaveRequests,
  lessonPlans,
  loans,
  marks,
  messages,
  notifications,
  paymentAllocations,
  payments,
  payrollRecords,
  permissions,
  publishedResults,
  rolePermissions,
  roles,
  schools,
  sections,
  staff,
  staffAttendance,
  stockMovements,
  studentGuardians,
  students,
  subjects,
  submissions,
  teacherAssignments,
  terms,
  timetableEntries,
  transportAssignments,
  transportRoutes,
  userRoles,
  users,
  vehicles,
} from './schema.ts';
import {
  DEFAULT_ROLE_PERMISSIONS,
  PERMISSIONS,
  ROLE_KEYS,
  ROLE_LABELS,
} from '../shared/types.ts';

let seedPromise: Promise<void> | null = null;

export async function ensureSeeded(): Promise<void> {
  if (!seedPromise) {
    seedPromise = runSeedIfEmpty().catch((err) => {
      seedPromise = null;
      throw err;
    });
  }
  return seedPromise;
}

async function runSeedIfEmpty(): Promise<void> {
  const existingSchools = await db.select({ id: schools.id }).from(schools).limit(1);
  if (existingSchools.length > 0) {
    return;
  }

  console.log('Seeding Oakridge School Management System database...');

  // 1. Roles & Permissions
  const roleIdByKey = new Map<string, number>();
  for (const key of ROLE_KEYS) {
    const [row] = await db
      .insert(roles)
      .values({
        key,
        name: ROLE_LABELS[key],
        description: `System role for ${ROLE_LABELS[key]}`,
        isSystem: true,
      })
      .onConflictDoNothing()
      .returning();
    if (row) {
      roleIdByKey.set(key, row.id);
    } else {
      const [found] = await db.select().from(roles).where(eq(roles.key, key));
      roleIdByKey.set(key, found.id);
    }
  }

  const permIdByKey = new Map<string, number>();
  for (const key of PERMISSIONS) {
    const moduleName = key.split('.')[0] ?? 'general';
    const [row] = await db
      .insert(permissions)
      .values({
        key,
        module: moduleName,
        description: `Permission to ${key.replace('.', ' ')}`,
      })
      .onConflictDoNothing()
      .returning();
    if (row) {
      permIdByKey.set(key, row.id);
    } else {
      const [found] = await db.select().from(permissions).where(eq(permissions.key, key));
      permIdByKey.set(key, found.id);
    }
  }

  for (const roleKey of ROLE_KEYS) {
    const rId = roleIdByKey.get(roleKey)!;
    for (const permKey of DEFAULT_ROLE_PERMISSIONS[roleKey]) {
      const pId = permIdByKey.get(permKey)!;
      await db
        .insert(rolePermissions)
        .values({ roleId: rId, permissionId: pId })
        .onConflictDoNothing();
    }
  }

  // 2. Schools (2 schools to enforce & prove multi-school data isolation)
  const [primarySchool] = await db
    .insert(schools)
    .values({
      code: 'OAK-01',
      name: 'Oakridge Preparatory Academy',
      motto: 'Integrity, Curiosity, Stewardship',
      email: 'office@oakridge.edu.local',
      phone: '+1 (555) 230-4800',
      address: '420 Cedar Grove Avenue, Northside',
      logoUrl: '/src/assets/images/school_crest_mark_1798353693828.jpg',
      currencyCode: 'USD',
      timezone: 'America/Los_Angeles',
      subscriptionPlan: 'enterprise',
      subscriptionStatus: 'active',
    })
    .returning();

  const [westbridgeSchool] = await db
    .insert(schools)
    .values({
      code: 'WBG-02',
      name: 'Westbridge International School',
      motto: 'Clarity in Thought, Kindness in Action',
      email: 'admin@westbridge.edu.local',
      phone: '+1 (555) 410-9200',
      address: '88 Harbor Terrace, Westside',
      currencyCode: 'USD',
      timezone: 'America/New_York',
      subscriptionPlan: 'standard',
      subscriptionStatus: 'active',
    })
    .returning();

  const schoolId = primarySchool.id;

  // Campuses
  const [mainCampus] = await db
    .insert(campuses)
    .values([
      {
        schoolId,
        code: 'MAIN',
        name: 'Main Senior Campus',
        address: '420 Cedar Grove Avenue',
        phone: '+1 (555) 230-4800',
        isPrimary: true,
      },
      {
        schoolId,
        code: 'NORTH',
        name: 'North Junior Wing',
        address: '450 Cedar Grove Avenue',
        phone: '+1 (555) 230-4810',
        isPrimary: false,
      },
    ])
    .returning();

  await db.insert(campuses).values({
    schoolId: westbridgeSchool.id,
    code: 'WB-MAIN',
    name: 'Westbridge Central',
    address: '88 Harbor Terrace',
    isPrimary: true,
  });

  // 3. Academic Years, Terms, Holidays, Grading Scales
  const [ay2025] = await db
    .insert(academicYears)
    .values({
      schoolId,
      name: '2025-2026',
      startDate: '2025-08-18',
      endDate: '2026-06-12',
      isCurrent: false,
    })
    .returning();

  const [ay2026] = await db
    .insert(academicYears)
    .values({
      schoolId,
      name: '2026-2027',
      startDate: '2026-08-17',
      endDate: '2027-06-11',
      isCurrent: true,
    })
    .returning();

  const [term1] = await db
    .insert(terms)
    .values([
      {
        schoolId,
        academicYearId: ay2026.id,
        name: 'Term 1 (Fall)',
        startDate: '2026-08-17',
        endDate: '2026-12-18',
        isCurrent: true,
      },
      {
        schoolId,
        academicYearId: ay2026.id,
        name: 'Term 2 (Spring)',
        startDate: '2027-01-11',
        endDate: '2027-06-11',
        isCurrent: false,
      },
    ])
    .returning();

  await db.insert(holidays).values([
    {
      schoolId,
      academicYearId: ay2026.id,
      title: 'Winter Break',
      startDate: '2026-12-21',
      endDate: '2027-01-08',
      description: 'Annual winter recess for students and faculty.',
    },
    {
      schoolId,
      academicYearId: ay2026.id,
      title: 'Founders Day',
      startDate: '2027-02-15',
      endDate: '2027-02-15',
      description: 'Campus commemoration and assembly.',
    },
    {
      schoolId,
      academicYearId: ay2026.id,
      title: 'Spring Recess',
      startDate: '2027-03-29',
      endDate: '2027-04-02',
      description: 'Mid-semester spring holiday.',
    },
  ]);

  const gradeBands = [
    { label: 'A+', minPercent: 93, maxPercent: 100, gpaPoints: 400, isPass: true },
    { label: 'A', minPercent: 85, maxPercent: 92, gpaPoints: 370, isPass: true },
    { label: 'B+', minPercent: 78, maxPercent: 84, gpaPoints: 330, isPass: true },
    { label: 'B', minPercent: 70, maxPercent: 77, gpaPoints: 300, isPass: true },
    { label: 'C', minPercent: 55, maxPercent: 69, gpaPoints: 230, isPass: true },
    { label: 'D', minPercent: 40, maxPercent: 54, gpaPoints: 150, isPass: true },
    { label: 'F', minPercent: 0, maxPercent: 39, gpaPoints: 0, isPass: false },
  ];
  await db.insert(gradingScales).values(
    gradeBands.map((b) => ({ schoolId, name: 'Standard GPA', ...b })),
  );

  // 4. Classes, Classrooms, Sections, Subjects
  const [grade9, grade10, grade11] = await db
    .insert(classes)
    .values([
      { schoolId, campusId: mainCampus.id, academicYearId: ay2026.id, name: 'Grade 9', levelOrder: 9, capacity: 70 },
      { schoolId, campusId: mainCampus.id, academicYearId: ay2026.id, name: 'Grade 10', levelOrder: 10, capacity: 70 },
      { schoolId, campusId: mainCampus.id, academicYearId: ay2026.id, name: 'Grade 11', levelOrder: 11, capacity: 60 },
    ])
    .returning();

  const [grade8Prev] = await db
    .insert(classes)
    .values({ schoolId, campusId: mainCampus.id, academicYearId: ay2025.id, name: 'Grade 8', levelOrder: 8, capacity: 70 })
    .returning();

  const [room101, room102, room201, lab1, room202] = await db
    .insert(classrooms)
    .values([
      { schoolId, campusId: mainCampus.id, code: 'R-101', name: 'Room 101', building: 'Cedar Hall', capacity: 35, roomType: 'classroom' },
      { schoolId, campusId: mainCampus.id, code: 'R-102', name: 'Room 102', building: 'Cedar Hall', capacity: 35, roomType: 'classroom' },
      { schoolId, campusId: mainCampus.id, code: 'R-201', name: 'Room 201', building: 'Maple Wing', capacity: 35, roomType: 'classroom' },
      { schoolId, campusId: mainCampus.id, code: 'LAB-1', name: 'Physics & Chem Lab', building: 'Science Block', capacity: 30, roomType: 'laboratory' },
      { schoolId, campusId: mainCampus.id, code: 'R-202', name: 'Room 202', building: 'Maple Wing', capacity: 35, roomType: 'classroom' },
    ])
    .returning();

  const [sec9A, sec9B, sec10A, sec11A] = await db
    .insert(sections)
    .values([
      { schoolId, classId: grade9.id, classroomId: room101.id, name: 'A', capacity: 35 },
      { schoolId, classId: grade9.id, classroomId: room102.id, name: 'B', capacity: 35 },
      { schoolId, classId: grade10.id, classroomId: room201.id, name: 'A', capacity: 35 },
      { schoolId, classId: grade11.id, classroomId: room202.id, name: 'A', capacity: 30 },
    ])
    .returning();

  const [sec8APrev] = await db
    .insert(sections)
    .values({ schoolId, classId: grade8Prev.id, classroomId: room101.id, name: 'A', capacity: 35 })
    .returning();

  const [subMath, subPhys, subEng, subHist, subCS] = await db
    .insert(subjects)
    .values([
      { schoolId, code: 'MATH', name: 'Mathematics', department: 'Sciences', hasPractical: false, credits: 4 },
      { schoolId, code: 'PHYS', name: 'Physics', department: 'Sciences', hasPractical: true, credits: 4 },
      { schoolId, code: 'ENGL', name: 'English Literature', department: 'Humanities', hasPractical: false, credits: 3 },
      { schoolId, code: 'HIST', name: 'World History', department: 'Humanities', hasPractical: false, credits: 3 },
      { schoolId, code: 'CS', name: 'Computer Science', department: 'Technology', hasPractical: true, credits: 4 },
    ])
    .returning();

  // 5. Demo Users (strictly for local testing, ALLOW_DEMO_ACCOUNTS gated)
  const demoUsersData = [
    { uid: 'demo-principal', email: 'principal@oakridge.edu.local', fullName: 'Dr. Eleanor Vance', role: 'principal' as const },
    { uid: 'demo-teacher', email: 'm.chen@oakridge.edu.local', fullName: 'Marcus Chen', role: 'teacher' as const },
    { uid: 'demo-teacher-2', email: 's.patel@oakridge.edu.local', fullName: 'Priya Patel', role: 'teacher' as const },
    { uid: 'demo-student', email: 'amara.osei@student.oakridge.edu.local', fullName: 'Amara Osei', role: 'student' as const },
    { uid: 'demo-parent', email: 'kwame.osei@parent.oakridge.edu.local', fullName: 'Kwame Osei', role: 'parent' as const },
    { uid: 'demo-accountant', email: 'finance@oakridge.edu.local', fullName: 'David Morales', role: 'accountant' as const },
    { uid: 'demo-admission', email: 'admissions@oakridge.edu.local', fullName: 'Hannah Brooks', role: 'admission_officer' as const },
    { uid: 'demo-librarian', email: 'library@oakridge.edu.local', fullName: 'Claire Bennett', role: 'librarian' as const },
    { uid: 'demo-transport', email: 'transport@oakridge.edu.local', fullName: 'Omar Farooq', role: 'transport_manager' as const },
    { uid: 'demo-hr', email: 'hr@oakridge.edu.local', fullName: 'Nadia Kowalski', role: 'hr_manager' as const },
  ];

  const userIdByUid = new Map<string, number>();
  for (const du of demoUsersData) {
    const [u] = await db
      .insert(users)
      .values({
        uid: du.uid,
        schoolId,
        email: du.email,
        fullName: du.fullName,
        isDemoAccount: true,
        isActive: true,
      })
      .returning();
    userIdByUid.set(du.uid, u.id);
    await db.insert(userRoles).values({
      userId: u.id,
      roleId: roleIdByKey.get(du.role)!,
      schoolId,
    });
  }

  // Westbridge isolated user
  await db.insert(users).values({
    uid: 'demo-westbridge-admin',
    schoolId: westbridgeSchool.id,
    email: 'principal@westbridge.edu.local',
    fullName: 'Arthur Sterling',
    isDemoAccount: true,
  });

  // 6. Staff & Teacher Assignments
  const [stPrincipal, stTeacher1, stTeacher2, stTeacher3, stAccountant, stLibrarian, stHR] = await db
    .insert(staff)
    .values([
      {
        schoolId,
        userId: userIdByUid.get('demo-principal')!,
        campusId: mainCampus.id,
        employeeCode: 'EMP-1001',
        fullName: 'Dr. Eleanor Vance',
        email: 'principal@oakridge.edu.local',
        phone: '+1 (555) 230-4801',
        department: 'Administration',
        designation: 'Principal',
        hireDate: '2019-07-01',
        baseSalaryCents: 980000,
        leaveBalanceDays: 22,
      },
      {
        schoolId,
        userId: userIdByUid.get('demo-teacher')!,
        campusId: mainCampus.id,
        employeeCode: 'EMP-1002',
        fullName: 'Marcus Chen',
        email: 'm.chen@oakridge.edu.local',
        phone: '+1 (555) 230-4812',
        department: 'Sciences',
        designation: 'Senior Mathematics & Physics Teacher',
        hireDate: '2021-08-10',
        baseSalaryCents: 640000,
        leaveBalanceDays: 16,
      },
      {
        schoolId,
        userId: userIdByUid.get('demo-teacher-2')!,
        campusId: mainCampus.id,
        employeeCode: 'EMP-1003',
        fullName: 'Priya Patel',
        email: 's.patel@oakridge.edu.local',
        phone: '+1 (555) 230-4814',
        department: 'Humanities',
        designation: 'English & History Lecturer',
        hireDate: '2022-08-15',
        baseSalaryCents: 595000,
        leaveBalanceDays: 18,
      },
      {
        schoolId,
        campusId: mainCampus.id,
        employeeCode: 'EMP-1004',
        fullName: 'Daniel Novak',
        email: 'd.novak@oakridge.edu.local',
        phone: '+1 (555) 230-4818',
        department: 'Technology',
        designation: 'Computer Science Teacher',
        hireDate: '2023-01-05',
        baseSalaryCents: 610000,
        leaveBalanceDays: 14,
      },
      {
        schoolId,
        userId: userIdByUid.get('demo-accountant')!,
        campusId: mainCampus.id,
        employeeCode: 'EMP-1005',
        fullName: 'David Morales',
        email: 'finance@oakridge.edu.local',
        phone: '+1 (555) 230-4821',
        department: 'Finance',
        designation: 'Lead Accountant',
        hireDate: '2020-04-12',
        baseSalaryCents: 670000,
        leaveBalanceDays: 15,
      },
      {
        schoolId,
        userId: userIdByUid.get('demo-librarian')!,
        campusId: mainCampus.id,
        employeeCode: 'EMP-1006',
        fullName: 'Claire Bennett',
        email: 'library@oakridge.edu.local',
        phone: '+1 (555) 230-4830',
        department: 'Library',
        designation: 'Head Librarian',
        hireDate: '2020-09-01',
        baseSalaryCents: 510000,
        leaveBalanceDays: 19,
      },
      {
        schoolId,
        userId: userIdByUid.get('demo-hr')!,
        campusId: mainCampus.id,
        employeeCode: 'EMP-1007',
        fullName: 'Nadia Kowalski',
        email: 'hr@oakridge.edu.local',
        phone: '+1 (555) 230-4840',
        department: 'Human Resources',
        designation: 'HR & Operations Manager',
        hireDate: '2021-03-15',
        baseSalaryCents: 630000,
        leaveBalanceDays: 20,
      },
    ])
    .returning();

  // Teacher Assignments (Marcus Chen teaches Grade 9A Math & Grade 10A Physics ONLY — enforcing scoping!)
  await db.insert(teacherAssignments).values([
    { schoolId, staffId: stTeacher1.id, sectionId: sec9A.id, subjectId: subMath.id, academicYearId: ay2026.id, isClassTeacher: true },
    { schoolId, staffId: stTeacher1.id, sectionId: sec10A.id, subjectId: subPhys.id, academicYearId: ay2026.id, isClassTeacher: false },
    { schoolId, staffId: stTeacher2.id, sectionId: sec9A.id, subjectId: subEng.id, academicYearId: ay2026.id, isClassTeacher: false },
    { schoolId, staffId: stTeacher2.id, sectionId: sec9B.id, subjectId: subHist.id, academicYearId: ay2026.id, isClassTeacher: true },
    { schoolId, staffId: stTeacher3.id, sectionId: sec10A.id, subjectId: subCS.id, academicYearId: ay2026.id, isClassTeacher: true },
    { schoolId, staffId: stTeacher3.id, sectionId: sec11A.id, subjectId: subCS.id, academicYearId: ay2026.id, isClassTeacher: true },
  ]);

  // 7. Students, Guardians, Enrollments (including historical 2025-2026 enrollment!)
  const studentRows = await db
    .insert(students)
    .values([
      {
        schoolId,
        userId: userIdByUid.get('demo-student')!,
        admissionNo: 'OAK-2025-001',
        firstName: 'Amara',
        lastName: 'Osei',
        dateOfBirth: '2012-03-14',
        gender: 'Female',
        email: 'amara.osei@student.oakridge.edu.local',
        phone: '+1 (555) 701-1001',
        address: '14 Birch Lane, Northside',
        emergencyContactName: 'Kwame Osei',
        emergencyContactPhone: '+1 (555) 701-2001',
        bloodGroup: 'O+',
        status: 'active',
        admissionDate: '2025-08-01',
      },
      {
        schoolId,
        admissionNo: 'OAK-2025-002',
        firstName: 'Liam',
        lastName: 'Gallagher',
        dateOfBirth: '2012-07-22',
        gender: 'Male',
        email: 'liam.g@student.oakridge.edu.local',
        phone: '+1 (555) 701-1002',
        address: '29 Pinecrest Drive',
        emergencyContactName: 'Rachel Gallagher',
        emergencyContactPhone: '+1 (555) 701-2002',
        bloodGroup: 'A+',
        status: 'active',
        admissionDate: '2025-08-01',
      },
      {
        schoolId,
        admissionNo: 'OAK-2025-003',
        firstName: 'Sofia',
        lastName: 'Mendoza',
        dateOfBirth: '2012-11-09',
        gender: 'Female',
        email: 'sofia.m@student.oakridge.edu.local',
        address: '108 Oak Terrace',
        emergencyContactName: 'Carlos Mendoza',
        emergencyContactPhone: '+1 (555) 701-2003',
        bloodGroup: 'B+',
        status: 'active',
        admissionDate: '2025-08-02',
      },
      {
        schoolId,
        admissionNo: 'OAK-2025-004',
        firstName: 'Noah',
        lastName: 'Kim',
        dateOfBirth: '2012-01-30',
        gender: 'Male',
        email: 'noah.k@student.oakridge.edu.local',
        address: '72 Elm Court',
        emergencyContactName: 'Min-Ji Kim',
        emergencyContactPhone: '+1 (555) 701-2004',
        bloodGroup: 'AB+',
        status: 'active',
        admissionDate: '2025-08-02',
      },
      {
        schoolId,
        admissionNo: 'OAK-2025-005',
        firstName: 'Zara',
        lastName: 'Haddad',
        dateOfBirth: '2011-05-19',
        gender: 'Female',
        email: 'zara.h@student.oakridge.edu.local',
        address: '305 Maple Street',
        emergencyContactName: 'Tariq Haddad',
        emergencyContactPhone: '+1 (555) 701-2005',
        bloodGroup: 'O-',
        status: 'active',
        admissionDate: '2024-08-05',
      },
      {
        schoolId,
        admissionNo: 'OAK-2025-006',
        firstName: 'Ethan',
        lastName: 'Brooks',
        dateOfBirth: '2011-09-12',
        gender: 'Male',
        email: 'ethan.b@student.oakridge.edu.local',
        address: '519 Willow Road',
        emergencyContactName: 'Claire Brooks',
        emergencyContactPhone: '+1 (555) 701-2006',
        bloodGroup: 'A-',
        status: 'active',
        admissionDate: '2024-08-06',
      },
      {
        schoolId,
        admissionNo: 'OAK-2026-007',
        firstName: 'Maya',
        lastName: 'Subramanian',
        dateOfBirth: '2012-06-03',
        gender: 'Female',
        email: 'maya.s@student.oakridge.edu.local',
        address: '62 Cedar Hollow',
        emergencyContactName: 'Arvind Subramanian',
        emergencyContactPhone: '+1 (555) 701-2007',
        bloodGroup: 'B+',
        status: 'active',
        admissionDate: '2026-08-01',
      },
      {
        schoolId,
        admissionNo: 'OAK-2026-008',
        firstName: 'Lucas',
        lastName: 'Olsen',
        dateOfBirth: '2010-12-04',
        gender: 'Male',
        email: 'lucas.o@student.oakridge.edu.local',
        address: '190 Summit View',
        emergencyContactName: 'Freya Olsen',
        emergencyContactPhone: '+1 (555) 701-2008',
        bloodGroup: 'O+',
        status: 'active',
        admissionDate: '2023-08-10',
      },
    ])
    .returning();

  const [sAmara, sLiam, sSofia, sNoah, sZara, sEthan, sMaya, sLucas] = studentRows;

  // Add isolated student in Westbridge school (must NEVER appear in Oakridge queries)
  await db.insert(students).values({
    schoolId: westbridgeSchool.id,
    admissionNo: 'WBG-2026-001',
    firstName: 'Hidden',
    lastName: 'WestbridgeStudent',
    dateOfBirth: '2012-04-04',
    gender: 'Female',
    status: 'active',
    admissionDate: '2026-08-01',
  });

  // Guardians
  const [gKwame, gRachel, gCarlos, gTariq] = await db
    .insert(guardians)
    .values([
      {
        schoolId,
        userId: userIdByUid.get('demo-parent')!,
        fullName: 'Kwame Osei',
        email: 'kwame.osei@parent.oakridge.edu.local',
        phone: '+1 (555) 701-2001',
        occupation: 'Civil Engineer',
        address: '14 Birch Lane, Northside',
      },
      {
        schoolId,
        fullName: 'Rachel Gallagher',
        email: 'r.gallagher@example.local',
        phone: '+1 (555) 701-2002',
        occupation: 'Architect',
        address: '29 Pinecrest Drive',
      },
      {
        schoolId,
        fullName: 'Carlos Mendoza',
        email: 'c.mendoza@example.local',
        phone: '+1 (555) 701-2003',
        occupation: 'Hospital Pharmacist',
        address: '108 Oak Terrace',
      },
      {
        schoolId,
        fullName: 'Tariq Haddad',
        email: 't.haddad@example.local',
        phone: '+1 (555) 701-2005',
        occupation: 'Software Architect',
        address: '305 Maple Street',
      },
    ])
    .returning();

  // Kwame Osei is parent of Amara Osei ONLY (enforcing strict parent isolation!)
  await db.insert(studentGuardians).values([
    { studentId: sAmara.id, guardianId: gKwame.id, relationship: 'Father', isPrimary: true },
    { studentId: sLiam.id, guardianId: gRachel.id, relationship: 'Mother', isPrimary: true },
    { studentId: sSofia.id, guardianId: gCarlos.id, relationship: 'Father', isPrimary: true },
    { studentId: sZara.id, guardianId: gTariq.id, relationship: 'Father', isPrimary: true },
  ]);

  // Enrollments (2025-2026 history + 2026-2027 current)
  await db.insert(enrollments).values([
    { schoolId, studentId: sAmara.id, academicYearId: ay2025.id, classId: grade8Prev.id, sectionId: sec8APrev.id, rollNo: '8A-01', status: 'promoted' },
    { schoolId, studentId: sAmara.id, academicYearId: ay2026.id, classId: grade9.id, sectionId: sec9A.id, rollNo: '9A-01', status: 'enrolled' },
    { schoolId, studentId: sLiam.id, academicYearId: ay2026.id, classId: grade9.id, sectionId: sec9A.id, rollNo: '9A-02', status: 'enrolled' },
    { schoolId, studentId: sSofia.id, academicYearId: ay2026.id, classId: grade9.id, sectionId: sec9A.id, rollNo: '9A-03', status: 'enrolled' },
    { schoolId, studentId: sNoah.id, academicYearId: ay2026.id, classId: grade9.id, sectionId: sec9B.id, rollNo: '9B-01', status: 'enrolled' },
    { schoolId, studentId: sMaya.id, academicYearId: ay2026.id, classId: grade9.id, sectionId: sec9B.id, rollNo: '9B-02', status: 'enrolled' },
    { schoolId, studentId: sZara.id, academicYearId: ay2026.id, classId: grade10.id, sectionId: sec10A.id, rollNo: '10A-01', status: 'enrolled' },
    { schoolId, studentId: sEthan.id, academicYearId: ay2026.id, classId: grade10.id, sectionId: sec10A.id, rollNo: '10A-02', status: 'enrolled' },
    { schoolId, studentId: sLucas.id, academicYearId: ay2026.id, classId: grade11.id, sectionId: sec11A.id, rollNo: '11A-01', status: 'enrolled' },
  ]);

  // 8. Admissions Pipeline
  await db.insert(admissionApplications).values([
    {
      schoolId,
      applicationNo: 'APP-2026-041',
      academicYearId: ay2026.id,
      targetClassId: grade9.id,
      applicantName: 'Owen Park',
      dateOfBirth: '2012-08-19',
      gender: 'Male',
      guardianName: 'Grace Park',
      guardianEmail: 'grace.park@example.local',
      guardianPhone: '+1 (555) 812-3301',
      previousSchool: 'St. Jude Middle School',
      documentsVerified: true,
      notes: 'Strong recommendation letter from science department.',
      status: 'approved',
    },
    {
      schoolId,
      applicationNo: 'APP-2026-042',
      academicYearId: ay2026.id,
      targetClassId: grade10.id,
      applicantName: 'Chloe Bennett',
      dateOfBirth: '2011-04-02',
      gender: 'Female',
      guardianName: 'Thomas Bennett',
      guardianEmail: 't.bennett@example.local',
      guardianPhone: '+1 (555) 812-3302',
      previousSchool: 'Riverbend High',
      documentsVerified: false,
      notes: 'Awaiting transfer certificate from previous school.',
      status: 'under_review',
    },
    {
      schoolId,
      applicationNo: 'APP-2026-043',
      academicYearId: ay2026.id,
      targetClassId: grade9.id,
      applicantName: 'Mateo Rivera',
      dateOfBirth: '2012-10-28',
      gender: 'Male',
      guardianName: 'Elena Rivera',
      guardianEmail: 'e.rivera@example.local',
      guardianPhone: '+1 (555) 812-3303',
      previousSchool: 'Greenleaf Academy',
      documentsVerified: false,
      notes: 'Submitted online inquiry form.',
      status: 'submitted',
    },
  ]);

  // 9. Timetable (conflict-free entries)
  await db.insert(timetableEntries).values([
    { schoolId, academicYearId: ay2026.id, sectionId: sec9A.id, subjectId: subMath.id, staffId: stTeacher1.id, classroomId: room101.id, dayOfWeek: 1, periodNo: 1, startTime: '08:30', endTime: '09:15' },
    { schoolId, academicYearId: ay2026.id, sectionId: sec9A.id, subjectId: subEng.id, staffId: stTeacher2.id, classroomId: room101.id, dayOfWeek: 1, periodNo: 2, startTime: '09:20', endTime: '10:05' },
    { schoolId, academicYearId: ay2026.id, sectionId: sec10A.id, subjectId: subPhys.id, staffId: stTeacher1.id, classroomId: lab1.id, dayOfWeek: 1, periodNo: 2, startTime: '09:20', endTime: '10:05' },
    { schoolId, academicYearId: ay2026.id, sectionId: sec10A.id, subjectId: subCS.id, staffId: stTeacher3.id, classroomId: room201.id, dayOfWeek: 1, periodNo: 1, startTime: '08:30', endTime: '09:15' },
    { schoolId, academicYearId: ay2026.id, sectionId: sec9A.id, subjectId: subMath.id, staffId: stTeacher1.id, classroomId: room101.id, dayOfWeek: 2, periodNo: 1, startTime: '08:30', endTime: '09:15' },
    { schoolId, academicYearId: ay2026.id, sectionId: sec9B.id, subjectId: subHist.id, staffId: stTeacher2.id, classroomId: room102.id, dayOfWeek: 2, periodNo: 2, startTime: '09:20', endTime: '10:05' },
    { schoolId, academicYearId: ay2026.id, sectionId: sec9A.id, subjectId: subMath.id, staffId: stTeacher1.id, classroomId: room101.id, dayOfWeek: 3, periodNo: 3, startTime: '10:25', endTime: '11:10' },
    { schoolId, academicYearId: ay2026.id, sectionId: sec10A.id, subjectId: subPhys.id, staffId: stTeacher1.id, classroomId: lab1.id, dayOfWeek: 4, periodNo: 2, startTime: '09:20', endTime: '10:05' },
  ]);

  // 10. Attendance Records (last 5 school days)
  const attDates = ['2026-12-18', '2026-12-21', '2026-12-22', '2026-12-23', '2026-12-24'];
  const attValues = [];
  for (const d of attDates) {
    attValues.push(
      { schoolId, studentId: sAmara.id, sectionId: sec9A.id, date: d, periodNo: 0, status: d === '2026-12-22' ? 'late' : 'present', markedByUserId: userIdByUid.get('demo-teacher')! },
      { schoolId, studentId: sLiam.id, sectionId: sec9A.id, date: d, periodNo: 0, status: d === '2026-12-23' ? 'absent' : 'present', markedByUserId: userIdByUid.get('demo-teacher')! },
      { schoolId, studentId: sSofia.id, sectionId: sec9A.id, date: d, periodNo: 0, status: 'present', markedByUserId: userIdByUid.get('demo-teacher')! },
      { schoolId, studentId: sZara.id, sectionId: sec10A.id, date: d, periodNo: 0, status: 'present', markedByUserId: userIdByUid.get('demo-teacher')! },
      { schoolId, studentId: sEthan.id, sectionId: sec10A.id, date: d, periodNo: 0, status: d === '2026-12-18' ? 'excused' : 'present', markedByUserId: userIdByUid.get('demo-teacher')! },
    );
  }
  await db.insert(attendanceRecords).values(attValues);

  await db.insert(staffAttendance).values([
    { schoolId, staffId: stTeacher1.id, date: '2026-12-24', status: 'present', checkInTime: '08:05' },
    { schoolId, staffId: stTeacher2.id, date: '2026-12-24', status: 'present', checkInTime: '08:12' },
    { schoolId, staffId: stTeacher3.id, date: '2026-12-24', status: 'on_leave', remarks: 'Approved casual leave' },
  ]);

  await db.insert(leaveRequests).values([
    {
      schoolId,
      staffId: stTeacher3.id,
      leaveType: 'casual',
      startDate: '2026-12-24',
      endDate: '2026-12-24',
      daysCount: 1,
      reason: 'Family medical appointment',
      status: 'approved',
      reviewedByUserId: userIdByUid.get('demo-principal')!,
      reviewNotes: 'Substitute coverage arranged.',
    },
    {
      schoolId,
      staffId: stTeacher2.id,
      leaveType: 'annual',
      startDate: '2027-01-18',
      endDate: '2027-01-20',
      daysCount: 3,
      reason: 'Attending regional educators conference',
      status: 'pending',
    },
  ]);

  // 11. Lesson Plans, Assignments & Submissions
  await db.insert(lessonPlans).values([
    {
      schoolId,
      sectionId: sec9A.id,
      subjectId: subMath.id,
      staffId: stTeacher1.id,
      title: 'Quadratic Equations & Completing the Square',
      objectives: 'Derive the quadratic formula and solve applied projectile problems.',
      lessonDate: '2026-12-28',
      status: 'planned',
    },
    {
      schoolId,
      sectionId: sec10A.id,
      subjectId: subPhys.id,
      staffId: stTeacher1.id,
      title: 'Conservation of Linear Momentum Lab',
      objectives: 'Verify elastic vs inelastic collisions using air track gliders.',
      lessonDate: '2026-12-29',
      status: 'planned',
    },
  ]);

  const [asgMath, asgEng] = await db
    .insert(assignments)
    .values([
      {
        schoolId,
        sectionId: sec9A.id,
        subjectId: subMath.id,
        staffId: stTeacher1.id,
        title: 'Problem Set 6: Quadratic Functions',
        instructions: 'Solve questions 1–12 showing all algebraic steps and graph sketches.',
        dueDate: '2027-01-14',
        maxMarks: 50,
        attachmentName: 'problem_set_6.pdf',
      },
      {
        schoolId,
        sectionId: sec9A.id,
        subjectId: subEng.id,
        staffId: stTeacher2.id,
        title: 'Comparative Essay: Macbeth & Ambition',
        instructions: 'Write a 900-word analytical essay citing at least three primary passages.',
        dueDate: '2027-01-18',
        maxMarks: 100,
      },
    ])
    .returning();

  await db.insert(submissions).values([
    {
      schoolId,
      assignmentId: asgMath.id,
      studentId: sAmara.id,
      content: 'Completed questions 1–12 with vertex-form derivations attached.',
      attachmentName: 'amara_ps6.pdf',
      marksAwarded: 46,
      feedback: 'Clear algebraic reasoning. Double-check axis labels on #9.',
      gradedByUserId: userIdByUid.get('demo-teacher')!,
      status: 'graded',
    },
    {
      schoolId,
      assignmentId: asgMath.id,
      studentId: sLiam.id,
      content: 'Submitted scanned worksheet pages 1–4.',
      attachmentName: 'liam_ps6.pdf',
      status: 'submitted',
    },
    {
      schoolId,
      assignmentId: asgEng.id,
      studentId: sAmara.id,
      content: 'Draft essay exploring Lady Macbeth as a mirror of ambition.',
      status: 'submitted',
    },
  ]);

  // 12. Exams, Exam Subjects, Marks & Published Results
  const [examMidterm] = await db
    .insert(exams)
    .values({
      schoolId,
      academicYearId: ay2026.id,
      termId: term1.id,
      name: 'Term 1 Midterm Assessment',
      startDate: '2026-10-12',
      endDate: '2026-10-20',
      passPercent: 40,
      status: 'published',
      publishedAt: new Date('2026-10-28T16:00:00Z'),
      publishedByUserId: userIdByUid.get('demo-principal')!,
    })
    .returning();

  const [examFinals] = await db
    .insert(exams)
    .values({
      schoolId,
      academicYearId: ay2026.id,
      termId: term1.id,
      name: 'Term 1 Final Examination',
      startDate: '2026-12-08',
      endDate: '2026-12-16',
      passPercent: 40,
      status: 'review',
    })
    .returning();

  const [esMath9, esEng9, esHist9] = await db
    .insert(examSubjects)
    .values([
      { schoolId, examId: examMidterm.id, classId: grade9.id, subjectId: subMath.id, examDate: '2026-10-12', maxTheoryMarks: 80, maxPracticalMarks: 20, weightPercent: 100 },
      { schoolId, examId: examMidterm.id, classId: grade9.id, subjectId: subEng.id, examDate: '2026-10-14', maxTheoryMarks: 100, maxPracticalMarks: 0, weightPercent: 100 },
      { schoolId, examId: examMidterm.id, classId: grade9.id, subjectId: subHist.id, examDate: '2026-10-16', maxTheoryMarks: 100, maxPracticalMarks: 0, weightPercent: 100 },
      { schoolId, examId: examFinals.id, classId: grade9.id, subjectId: subMath.id, examDate: '2026-12-08', maxTheoryMarks: 80, maxPracticalMarks: 20, weightPercent: 100 },
    ])
    .returning();

  await db.insert(marks).values([
    { schoolId, examSubjectId: esMath9.id, studentId: sAmara.id, theoryMarks: 74, practicalMarks: 18, enteredByUserId: userIdByUid.get('demo-teacher')! },
    { schoolId, examSubjectId: esEng9.id, studentId: sAmara.id, theoryMarks: 88, practicalMarks: 0, enteredByUserId: userIdByUid.get('demo-teacher-2')! },
    { schoolId, examSubjectId: esHist9.id, studentId: sAmara.id, theoryMarks: 85, practicalMarks: 0, enteredByUserId: userIdByUid.get('demo-teacher-2')! },
    { schoolId, examSubjectId: esMath9.id, studentId: sLiam.id, theoryMarks: 62, practicalMarks: 15, enteredByUserId: userIdByUid.get('demo-teacher')! },
    { schoolId, examSubjectId: esEng9.id, studentId: sLiam.id, theoryMarks: 76, practicalMarks: 0, enteredByUserId: userIdByUid.get('demo-teacher-2')! },
    { schoolId, examSubjectId: esHist9.id, studentId: sLiam.id, theoryMarks: 71, practicalMarks: 0, enteredByUserId: userIdByUid.get('demo-teacher-2')! },
    { schoolId, examSubjectId: esMath9.id, studentId: sSofia.id, theoryMarks: 70, practicalMarks: 19, enteredByUserId: userIdByUid.get('demo-teacher')! },
    { schoolId, examSubjectId: esEng9.id, studentId: sSofia.id, theoryMarks: 82, practicalMarks: 0, enteredByUserId: userIdByUid.get('demo-teacher-2')! },
    { schoolId, examSubjectId: esHist9.id, studentId: sSofia.id, theoryMarks: 79, practicalMarks: 0, enteredByUserId: userIdByUid.get('demo-teacher-2')! },
  ]);

  await db.insert(publishedResults).values([
    {
      schoolId,
      examId: examMidterm.id,
      studentId: sAmara.id,
      classId: grade9.id,
      totalObtained: 265,
      totalPossible: 300,
      percentage: 8833,
      gradeLabel: 'A',
      gpaPoints: 370,
      rankInClass: 1,
      isPass: true,
      isLocked: true,
      snapshotJson: [
        { subjectName: 'Mathematics', theory: 74, practical: 18, total: 92, max: 100, isAbsent: false },
        { subjectName: 'English Literature', theory: 88, practical: 0, total: 88, max: 100, isAbsent: false },
        { subjectName: 'World History', theory: 85, practical: 0, total: 85, max: 100, isAbsent: false },
      ],
    },
    {
      schoolId,
      examId: examMidterm.id,
      studentId: sSofia.id,
      classId: grade9.id,
      totalObtained: 250,
      totalPossible: 300,
      percentage: 8333,
      gradeLabel: 'B+',
      gpaPoints: 330,
      rankInClass: 2,
      isPass: true,
      isLocked: true,
      snapshotJson: [
        { subjectName: 'Mathematics', theory: 70, practical: 19, total: 89, max: 100, isAbsent: false },
        { subjectName: 'English Literature', theory: 82, practical: 0, total: 82, max: 100, isAbsent: false },
        { subjectName: 'World History', theory: 79, practical: 0, total: 79, max: 100, isAbsent: false },
      ],
    },
    {
      schoolId,
      examId: examMidterm.id,
      studentId: sLiam.id,
      classId: grade9.id,
      totalObtained: 224,
      totalPossible: 300,
      percentage: 7467,
      gradeLabel: 'B',
      gpaPoints: 300,
      rankInClass: 3,
      isPass: true,
      isLocked: true,
      snapshotJson: [
        { subjectName: 'Mathematics', theory: 62, practical: 15, total: 77, max: 100, isAbsent: false },
        { subjectName: 'English Literature', theory: 76, practical: 0, total: 76, max: 100, isAbsent: false },
        { subjectName: 'World History', theory: 71, practical: 0, total: 71, max: 100, isAbsent: false },
      ],
    },
  ]);

  // 13. Fees & Finance (Integer cents!)
  const [catTuition, catLab, catTransport] = await db
    .insert(feeCategories)
    .values([
      { schoolId, name: 'Tuition Fee', description: 'Core academic term tuition', isRecurring: true },
      { schoolId, name: 'Laboratory & Tech Fee', description: 'Science labs and computer studio resources', isRecurring: true },
      { schoolId, name: 'Transport Fee', description: 'Monthly campus bus shuttle', isRecurring: true },
    ])
    .returning();

  await db.insert(feeStructures).values([
    { schoolId, academicYearId: ay2026.id, classId: grade9.id, feeCategoryId: catTuition.id, amountCents: 185000, frequency: 'termly', dueDayOfMonth: 15, lateFeeCents: 5000 },
    { schoolId, academicYearId: ay2026.id, classId: grade9.id, feeCategoryId: catLab.id, amountCents: 25000, frequency: 'termly', dueDayOfMonth: 15, lateFeeCents: 0 },
    { schoolId, academicYearId: ay2026.id, classId: grade10.id, feeCategoryId: catTuition.id, amountCents: 205000, frequency: 'termly', dueDayOfMonth: 15, lateFeeCents: 5000 },
    { schoolId, academicYearId: ay2026.id, classId: grade11.id, feeCategoryId: catTuition.id, amountCents: 225000, frequency: 'termly', dueDayOfMonth: 15, lateFeeCents: 5000 },
  ]);

  const [invAmara, invLiam, invSofia, invZara] = await db
    .insert(invoices)
    .values([
      {
        schoolId,
        studentId: sAmara.id,
        academicYearId: ay2026.id,
        termId: term1.id,
        invoiceNo: 'INV-2026-1001',
        title: 'Term 1 Tuition & Lab Fee',
        periodKey: '2026-T1-CORE',
        issueDate: '2026-08-20',
        dueDate: '2026-09-15',
        subtotalCents: 210000,
        discountCents: 10000, // Merit scholarship
        lateFeeCents: 0,
        totalCents: 200000,
        paidCents: 120000,
        balanceCents: 80000,
        status: 'partial',
        createdByUserId: userIdByUid.get('demo-accountant')!,
      },
      {
        schoolId,
        studentId: sLiam.id,
        academicYearId: ay2026.id,
        termId: term1.id,
        invoiceNo: 'INV-2026-1002',
        title: 'Term 1 Tuition & Lab Fee',
        periodKey: '2026-T1-CORE',
        issueDate: '2026-08-20',
        dueDate: '2026-09-15',
        subtotalCents: 210000,
        discountCents: 0,
        lateFeeCents: 0,
        totalCents: 210000,
        paidCents: 210000,
        balanceCents: 0,
        status: 'paid',
        createdByUserId: userIdByUid.get('demo-accountant')!,
      },
      {
        schoolId,
        studentId: sSofia.id,
        academicYearId: ay2026.id,
        termId: term1.id,
        invoiceNo: 'INV-2026-1003',
        title: 'Term 1 Tuition & Lab Fee',
        periodKey: '2026-T1-CORE',
        issueDate: '2026-08-20',
        dueDate: '2026-09-15',
        subtotalCents: 210000,
        discountCents: 0,
        lateFeeCents: 5000,
        totalCents: 215000,
        paidCents: 0,
        balanceCents: 215000,
        status: 'overdue',
        createdByUserId: userIdByUid.get('demo-accountant')!,
      },
      {
        schoolId,
        studentId: sZara.id,
        academicYearId: ay2026.id,
        termId: term1.id,
        invoiceNo: 'INV-2026-1004',
        title: 'Term 1 Tuition & Transport',
        periodKey: '2026-T1-CORE',
        issueDate: '2026-08-20',
        dueDate: '2026-09-15',
        subtotalCents: 217000,
        discountCents: 0,
        lateFeeCents: 0,
        totalCents: 217000,
        paidCents: 217000,
        balanceCents: 0,
        status: 'paid',
        createdByUserId: userIdByUid.get('demo-accountant')!,
      },
    ])
    .returning();

  await db.insert(invoiceItems).values([
    { invoiceId: invAmara.id, feeCategoryId: catTuition.id, description: 'Grade 9 Term 1 Tuition', quantity: 1, unitAmountCents: 185000, lineTotalCents: 185000 },
    { invoiceId: invAmara.id, feeCategoryId: catLab.id, description: 'Laboratory & Tech Fee', quantity: 1, unitAmountCents: 25000, lineTotalCents: 25000 },
    { invoiceId: invLiam.id, feeCategoryId: catTuition.id, description: 'Grade 9 Term 1 Tuition', quantity: 1, unitAmountCents: 185000, lineTotalCents: 185000 },
    { invoiceId: invLiam.id, feeCategoryId: catLab.id, description: 'Laboratory & Tech Fee', quantity: 1, unitAmountCents: 25000, lineTotalCents: 25000 },
    { invoiceId: invSofia.id, feeCategoryId: catTuition.id, description: 'Grade 9 Term 1 Tuition', quantity: 1, unitAmountCents: 185000, lineTotalCents: 185000 },
    { invoiceId: invSofia.id, feeCategoryId: catLab.id, description: 'Laboratory & Tech Fee', quantity: 1, unitAmountCents: 25000, lineTotalCents: 25000 },
    { invoiceId: invZara.id, feeCategoryId: catTuition.id, description: 'Grade 10 Term 1 Tuition', quantity: 1, unitAmountCents: 205000, lineTotalCents: 205000 },
    { invoiceId: invZara.id, feeCategoryId: catTransport.id, description: 'Route A Shuttle', quantity: 1, unitAmountCents: 12000, lineTotalCents: 12000 },
  ]);

  const [pay1, pay2, pay3] = await db
    .insert(payments)
    .values([
      {
        schoolId,
        studentId: sAmara.id,
        receiptNo: 'RCP-2026-5001',
        idempotencyKey: 'seed-pay-amara-1',
        amountCents: 120000,
        method: 'bank_transfer',
        referenceNo: 'TRX-884120',
        paidDate: '2026-09-05',
        notes: 'Partial Term 1 installment via bank wire',
        recordedByUserId: userIdByUid.get('demo-accountant')!,
      },
      {
        schoolId,
        studentId: sLiam.id,
        receiptNo: 'RCP-2026-5002',
        idempotencyKey: 'seed-pay-liam-1',
        amountCents: 210000,
        method: 'check',
        referenceNo: 'CHK-00492',
        paidDate: '2026-09-10',
        notes: 'Full payment by check',
        recordedByUserId: userIdByUid.get('demo-accountant')!,
      },
      {
        schoolId,
        studentId: sZara.id,
        receiptNo: 'RCP-2026-5003',
        idempotencyKey: 'seed-pay-zara-1',
        amountCents: 217000,
        method: 'bank_transfer',
        referenceNo: 'TRX-890122',
        paidDate: '2026-09-12',
        notes: 'Full term tuition + transport',
        recordedByUserId: userIdByUid.get('demo-accountant')!,
      },
    ])
    .returning();

  await db.insert(paymentAllocations).values([
    { paymentId: pay1.id, invoiceId: invAmara.id, allocatedCents: 120000 },
    { paymentId: pay2.id, invoiceId: invLiam.id, allocatedCents: 210000 },
    { paymentId: pay3.id, invoiceId: invZara.id, allocatedCents: 217000 },
  ]);

  await db.insert(expenses).values([
    { schoolId, category: 'Utilities', vendor: 'City Power & Water', description: 'November electricity & water supply', amountCents: 184500, expenseDate: '2026-12-01', paymentMethod: 'bank_transfer', referenceNo: 'UTIL-2026-11', recordedByUserId: userIdByUid.get('demo-accountant')! },
    { schoolId, category: 'Lab Supplies', vendor: 'Precision Scientific Co.', description: 'Optics kits and glassware replenishment', amountCents: 94200, expenseDate: '2026-12-09', paymentMethod: 'manual_pos', referenceNo: 'PO-4412', recordedByUserId: userIdByUid.get('demo-accountant')! },
    { schoolId, category: 'Maintenance', vendor: 'Northside Facilities Ltd.', description: 'Heating inspection and filter replacements', amountCents: 126000, expenseDate: '2026-12-16', paymentMethod: 'bank_transfer', referenceNo: 'FAC-1188', recordedByUserId: userIdByUid.get('demo-accountant')! },
  ]);

  // 14. Library
  const [b1, b2, b3] = await db
    .insert(books)
    .values([
      { schoolId, isbn: '978-0-14-312774-1', title: 'Introduction to Classical Mechanics', author: 'David Morin', category: 'Physics', publisher: 'Cambridge Press', publishedYear: 2021, shelfLocation: 'SCI-B2' },
      { schoolId, isbn: '978-0-06-112008-4', title: 'To Kill a Mockingbird', author: 'Harper Lee', category: 'Literature', publisher: 'Harper Perennial', publishedYear: 2006, shelfLocation: 'LIT-A4' },
      { schoolId, isbn: '978-0-262-04630-5', title: 'Introduction to Algorithms', author: 'Cormen et al.', category: 'Computer Science', publisher: 'MIT Press', publishedYear: 2022, shelfLocation: 'TECH-C1' },
    ])
    .returning();

  const [copy1, copy2, copy3, copy4] = await db
    .insert(bookCopies)
    .values([
      { schoolId, bookId: b1.id, barcode: 'BC-1001', condition: 'good', status: 'loaned' },
      { schoolId, bookId: b1.id, barcode: 'BC-1002', condition: 'good', status: 'available' },
      { schoolId, bookId: b2.id, barcode: 'BC-2001', condition: 'good', status: 'available' },
      { schoolId, bookId: b3.id, barcode: 'BC-3001', condition: 'good', status: 'loaned' },
    ])
    .returning();

  const [loan1] = await db
    .insert(loans)
    .values([
      { schoolId, copyId: copy1.id, studentId: sAmara.id, issuedDate: '2026-12-01', dueDate: '2026-12-15', status: 'overdue' },
      { schoolId, copyId: copy4.id, studentId: sZara.id, issuedDate: '2026-12-18', dueDate: '2027-01-04', status: 'active' },
    ])
    .returning();

  await db.insert(fines).values({
    schoolId,
    loanId: loan1.id,
    amountCents: 550,
    reason: 'Overdue return (11 days past due)',
    status: 'unpaid',
  });

  // Suppress unused variable notice
  void copy2;
  void copy3;

  // 15. Transport
  const [drv1, drv2] = await db
    .insert(drivers)
    .values([
      { schoolId, fullName: 'Robert Hayes', licenseNo: 'CDL-994821', phone: '+1 (555) 622-0101', status: 'active' },
      { schoolId, fullName: 'Samuel Okafor', licenseNo: 'CDL-772104', phone: '+1 (555) 622-0102', status: 'active' },
    ])
    .returning();

  const [routeA, routeB] = await db
    .insert(transportRoutes)
    .values([
      {
        schoolId,
        code: 'RT-01',
        name: 'Northside Express',
        stopsJson: ['Birch Lane Plaza', 'Maple Corner', 'Cedar Library', 'Oakridge Main Gate'],
        monthlyFeeCents: 12000,
      },
      {
        schoolId,
        code: 'RT-02',
        name: 'Harbor & West Loop',
        stopsJson: ['Pinecrest Park', 'Summit Station', 'Elm Court', 'Oakridge Main Gate'],
        monthlyFeeCents: 13500,
      },
    ])
    .returning();

  await db.insert(vehicles).values([
    { schoolId, routeId: routeA.id, driverId: drv1.id, registrationNo: 'BUS-14-OK', model: 'Blue Bird Vision 2023', capacity: 42, status: 'active' },
    { schoolId, routeId: routeB.id, driverId: drv2.id, registrationNo: 'BUS-19-OK', model: 'Thomas Saf-T-Liner 2022', capacity: 38, status: 'active' },
  ]);

  await db.insert(transportAssignments).values([
    { schoolId, studentId: sAmara.id, routeId: routeA.id, stopName: 'Birch Lane Plaza', status: 'active' },
    { schoolId, studentId: sZara.id, routeId: routeA.id, stopName: 'Maple Corner', status: 'active' },
    { schoolId, studentId: sLiam.id, routeId: routeB.id, stopName: 'Pinecrest Park', status: 'active' },
  ]);

  // 16. Payroll & Inventory Assets
  await db.insert(payrollRecords).values([
    { schoolId, staffId: stPrincipal.id, periodMonth: '2026-12', baseSalaryCents: 980000, allowancesCents: 45000, deductionsCents: 145000, netPayCents: 880000, status: 'paid', paidDate: '2026-12-20' },
    { schoolId, staffId: stTeacher1.id, periodMonth: '2026-12', baseSalaryCents: 640000, allowancesCents: 25000, deductionsCents: 89000, netPayCents: 576000, status: 'paid', paidDate: '2026-12-20' },
    { schoolId, staffId: stTeacher2.id, periodMonth: '2026-12', baseSalaryCents: 595000, allowancesCents: 20000, deductionsCents: 82000, netPayCents: 533000, status: 'approved' },
    { schoolId, staffId: stAccountant.id, periodMonth: '2026-12', baseSalaryCents: 670000, allowancesCents: 20000, deductionsCents: 94000, netPayCents: 596000, status: 'paid', paidDate: '2026-12-20' },
    { schoolId, staffId: stLibrarian.id, periodMonth: '2026-12', baseSalaryCents: 510000, allowancesCents: 15000, deductionsCents: 71000, netPayCents: 454000, status: 'draft' },
    { schoolId, staffId: stHR.id, periodMonth: '2026-12', baseSalaryCents: 630000, allowancesCents: 20000, deductionsCents: 87000, netPayCents: 563000, status: 'approved' },
  ]);

  const [assetProj, assetLaptops] = await db
    .insert(assets)
    .values([
      { schoolId, assetCode: 'AST-001', name: 'Epson Laser Classroom Projectors', category: 'AV Equipment', quantity: 14, minThreshold: 4, location: 'Main Building', condition: 'good', unitValueCents: 65000 },
      { schoolId, assetCode: 'AST-002', name: 'Student Chromebooks (14")', category: 'Computing', quantity: 62, minThreshold: 15, location: 'Mobile Carts 1-3', condition: 'good', unitValueCents: 32000 },
      { schoolId, assetCode: 'AST-003', name: 'Digital Microscopes', category: 'Lab Equipment', quantity: 3, minThreshold: 6, location: 'Science Block', condition: 'fair', unitValueCents: 48000 },
    ])
    .returning();

  await db.insert(stockMovements).values([
    { schoolId, assetId: assetLaptops.id, movementType: 'in', quantityDelta: 12, notes: 'Fall semester replacement order', recordedByUserId: userIdByUid.get('demo-principal')! },
    { schoolId, assetId: assetProj.id, movementType: 'allocation', quantityDelta: -2, notes: 'Installed in Maple Wing rooms 201 & 202', recordedByUserId: userIdByUid.get('demo-principal')! },
  ]);

  // 17. Communication, Events, Appointments & Audit Logs
  await db.insert(announcements).values([
    {
      schoolId,
      title: 'Term 1 Report Cards Published',
      body: 'Midterm assessment reports for Grade 9 are now published and available for parents and students inside the Exams & Results portal.',
      targetRole: 'all',
      priority: 'important',
      publishedByUserId: userIdByUid.get('demo-principal')!,
    },
    {
      schoolId,
      title: 'Parent-Teacher Conference Sign-Ups Open',
      body: 'Appointment slots for the January 15 conference day are now open. Parents can reserve 15-minute meetings with subject teachers.',
      targetRole: 'parent',
      priority: 'normal',
      publishedByUserId: userIdByUid.get('demo-principal')!,
    },
    {
      schoolId,
      title: 'Grade 10 Physics Lab Safety Briefing',
      body: 'All Grade 10 Section A students must review the momentum lab sheet before Thursday period 2.',
      targetRole: 'student',
      priority: 'normal',
      publishedByUserId: userIdByUid.get('demo-teacher')!,
    },
  ]);

  const [conv1] = await db
    .insert(conversations)
    .values({
      schoolId,
      subject: 'Amara midterm progress & math enrichment',
      participantOneUserId: userIdByUid.get('demo-parent')!,
      participantTwoUserId: userIdByUid.get('demo-teacher')!,
      studentId: sAmara.id,
    })
    .returning();

  await db.insert(messages).values([
    {
      conversationId: conv1.id,
      senderUserId: userIdByUid.get('demo-parent')!,
      body: 'Hello Mr. Chen, thank you for the feedback on Amara’s midterm math work. Are there any recommended challenge problems over the break?',
    },
    {
      conversationId: conv1.id,
      senderUserId: userIdByUid.get('demo-teacher')!,
      body: 'Hello Mr. Osei! Amara scored 92% overall in Mathematics. I will share the optional Olympiad practice packet with her before Friday.',
    },
  ]);

  await db.insert(notifications).values([
    {
      schoolId,
      userId: userIdByUid.get('demo-parent')!,
      title: 'Invoice Balance Reminder',
      body: 'INV-2026-1001 has a remaining balance of $800.00.',
      linkPath: '/finance',
      isRead: false,
    },
    {
      schoolId,
      userId: userIdByUid.get('demo-principal')!,
      title: 'Pending Leave Request',
      body: 'Priya Patel requested 3 days of annual leave starting Jan 18.',
      linkPath: '/hr',
      isRead: false,
    },
  ]);

  const [ptmEvent] = await db
    .insert(events)
    .values([
      {
        schoolId,
        title: 'Parent-Teacher Conference Day',
        eventType: 'ptm',
        eventDate: '2027-01-15',
        startTime: '13:00',
        endTime: '17:30',
        location: 'Cedar Hall Atrium',
        description: 'Individual 15-minute progress reviews with homeroom and subject faculty.',
      },
      {
        schoolId,
        title: 'Winter Science Symposium',
        eventType: 'school_event',
        eventDate: '2027-01-29',
        startTime: '09:30',
        endTime: '12:30',
        location: 'Main Auditorium',
        description: 'Student research posters and physics demonstrations.',
      },
    ])
    .returning();

  await db.insert(appointments).values({
    schoolId,
    eventId: ptmEvent.id,
    guardianUserId: userIdByUid.get('demo-parent')!,
    staffId: stTeacher1.id,
    studentId: sAmara.id,
    appointmentDate: '2027-01-15',
    timeSlot: '14:00 - 14:15',
    reason: 'Review Term 1 Math & upcoming honors track',
    status: 'booked',
  });

  await db.insert(auditLogs).values([
    {
      schoolId,
      actorUserId: userIdByUid.get('demo-principal')!,
      action: 'exam.publish',
      entityType: 'exam',
      entityId: String(examMidterm.id),
      summary: 'Published Term 1 Midterm Assessment results for Grade 9',
    },
    {
      schoolId,
      actorUserId: userIdByUid.get('demo-accountant')!,
      action: 'payment.record',
      entityType: 'payment',
      entityId: String(pay1.id),
      summary: 'Recorded partial payment RCP-2026-5001 ($1,200.00) against INV-2026-1001',
    },
  ]);

  console.log('Seed complete.');
}
