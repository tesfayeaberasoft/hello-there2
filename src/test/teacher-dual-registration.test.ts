import { describe, expect, it } from 'vitest';
import { am } from '@/i18n/am';
import { studentTeacherIdentity, teacherWorkspaceAllows } from '@/lib/rules/teacher-registration';
import type { Student, User } from '@/types/models';

const tenant = { id: 't1', slug: 's1' };
const student = { id: 'st1', status: 'active', tenant_id: 't1' } as unknown as Student;
const user = { id: 'u1', role: 'student', studentId: 'st1', tenantId: 't1' } as unknown as User;

describe('dual teacher registration', () => {
  it('keeps distinct labels for the teachers page and teacher workspace', () => {
    const e = (am as unknown as { phase2: { education: Record<string, string> } }).phase2.education;
    expect(e['teachersPage']).toBe('የመምህራን ፔጅ');
    expect(e['teacherWorkspace']).toBe('የመምህር ወርክስፔስ');
  });
  it('links an existing student to their own account (one identity)', () => {
    const r = studentTeacherIdentity('st1', [student], [user], [], tenant);
    expect(r.ok && r.user.id).toBe('u1');
  });
  it('rejects a student from another school', () => {
    expect(studentTeacherIdentity('st1', [student], [user], [], { id: 't2', slug: 's2' }).ok).toBe(false);
  });
  it('limits an external teacher to the education page', () => {
    expect(teacherWorkspaceAllows({ role: 'teacher', teacherOnly: true }, '/s1/education')).toBe(true);
    expect(teacherWorkspaceAllows({ role: 'teacher', teacherOnly: true }, '/s1/students')).toBe(false);
  });
});
