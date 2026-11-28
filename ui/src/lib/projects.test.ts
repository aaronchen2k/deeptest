import assert from 'node:assert/strict';
import test from 'node:test';
import type {UserView} from './api.ts';
import {
  canManageProject,
  formatRelativeTime,
  hasProjectDraftErrors,
  initials,
  memberRoleLabel,
  normalizeProjectDraft,
  projectStatusLabel,
  validateProjectDraft,
  type ProjectDraft,
} from './projects.ts';

const validDraft: ProjectDraft = {
  code: 'alpha-project',
  name: 'Alpha Project',
  description: 'Core collaboration project',
  status: 'active',
};

test('accepts a valid project draft', () => {
  assert.deepEqual(validateProjectDraft(validDraft), {});
  assert.equal(hasProjectDraftErrors(validateProjectDraft(validDraft)), false);
});

test('normalizes code, name, and description before saving', () => {
  assert.deepEqual(
    normalizeProjectDraft({
      code: '  ALPHA_Project  ',
      name: '  Alpha Project  ',
      description: '  description  ',
      status: 'archived',
    }),
    {
      code: 'alpha_project',
      name: 'Alpha Project',
      description: 'description',
      status: 'archived',
    }
  );
});

test('rejects invalid codes and out-of-range fields', () => {
  const errors = validateProjectDraft({
    code: 'Bad code!',
    name: 'A',
    description: 'x'.repeat(2001),
    status: 'active',
  });
  assert.match(errors.code ?? '', /仅支持/);
  assert.match(errors.name ?? '', /2 到 120/);
  assert.match(errors.description ?? '', /2000/);
});

test('formats relative times across the supported thresholds', () => {
  const now = Date.parse('2026-11-27T10:00:00.000Z');
  assert.equal(formatRelativeTime('2026-11-27T09:59:30.000Z', now), '刚刚');
  assert.equal(formatRelativeTime('2026-11-27T09:20:00.000Z', now), '40 分钟前');
  assert.equal(formatRelativeTime('2026-11-27T06:00:00.000Z', now), '4 小时前');
  assert.equal(formatRelativeTime('2026-11-24T10:00:00.000Z', now), '3 天前');
});

test('renders stable labels and initials', () => {
  assert.equal(projectStatusLabel('active'), '活跃');
  assert.equal(projectStatusLabel('archived'), '已归档');
  assert.equal(memberRoleLabel('owner'), '负责人');
  assert.equal(memberRoleLabel('admin'), '项目管理员');
  assert.equal(memberRoleLabel('member'), '成员');
  assert.equal(initials('Aaron Chen'), 'AC');
  assert.equal(initials('测试项目'), '测试');
});

test('allows platform admins, owners, and project admins to manage a project', () => {
  const member = {id: 7, role: 'member'} as UserView;
  const admin = {id: 1, role: 'admin'} as UserView;
  const project = {ownerId: 99};
  assert.equal(canManageProject(admin, project), true);
  assert.equal(canManageProject(member, project, 'admin'), true);
  assert.equal(canManageProject(member, {ownerId: 7}), true);
  assert.equal(canManageProject(member, project, 'member'), false);
  assert.equal(canManageProject(null, project), false);
});
