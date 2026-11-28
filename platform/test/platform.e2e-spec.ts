import 'reflect-metadata';
import type { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApplication } from '../src/main';
import { UsersService } from '../src/users/users.service';

type LoginResponse = {
  accessToken: string;
  user: { id: number; username: string; role: string };
};

describe('DeepTest platform API', () => {
  let app: INestApplication;
  let adminToken: string;
  let adminId: number;
  let memberToken: string;
  let memberId: number;
  let otherToken: string;
  let otherId: number;
  let projectId: number;

  const http = () => request(app.getHttpServer());
  const auth = (token: string) => ({ Authorization: `Bearer ${token}` });

  beforeAll(async () => {
    const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = moduleRef.createNestApplication();
    configureApplication(app);
    await app.init();

    await app.get(UsersService).ensureBootstrapAdmin({
      username: 'admin',
      email: 'admin@example.com',
      password: 'AdminPass123!',
      displayName: 'Administrator',
    });

    const login = await http()
      .post('/api/auth/login')
      .send({ identifier: 'admin', password: 'AdminPass123!' })
      .expect(200);
    const body = login.body as LoginResponse;
    adminToken = body.accessToken;
    adminId = body.user.id;

    const member = await http()
      .post('/api/users')
      .set(auth(adminToken))
      .send({
        username: 'member.one',
        email: 'member.one@example.com',
        displayName: 'Member One',
        password: 'MemberPass123!',
      })
      .expect(201);
    memberId = member.body.id;

    const other = await http()
      .post('/api/users')
      .set(auth(adminToken))
      .send({
        username: 'member.two',
        email: 'member.two@example.com',
        displayName: 'Member Two',
        password: 'MemberPass123!',
      })
      .expect(201);
    otherId = other.body.id;

    memberToken = (await http()
      .post('/api/auth/login')
      .send({ identifier: 'member.one@example.com', password: 'MemberPass123!' })
      .expect(200)).body.accessToken;
    otherToken = (await http()
      .post('/api/auth/login')
      .send({ identifier: 'member.two', password: 'MemberPass123!' })
      .expect(200)).body.accessToken;
  });

  afterAll(async () => {
    await app.close();
  });

  it('exposes health without authentication and protects management endpoints', async () => {
    await http().get('/api/health').expect(200, { status: 'ok' });
    await http().get('/api/users').expect(401);
    await http().get('/api/projects').expect(401);
  });

  it('returns the current profile without leaking password hashes', async () => {
    const response = await http().get('/api/auth/me').set(auth(memberToken)).expect(200);
    expect(response.body).toMatchObject({ id: memberId, username: 'member.one', role: 'member' });
    expect(response.body).not.toHaveProperty('passwordHash');
  });

  it('restricts user management to administrators', async () => {
    await http().get('/api/users').set(auth(memberToken)).expect(403);

    const response = await http().get('/api/users?keyword=member').set(auth(adminToken)).expect(200);
    expect(response.body.total).toBe(2);
    expect(response.body.items).toHaveLength(2);
    expect(response.body.items.every((user: Record<string, unknown>) => !('passwordHash' in user))).toBe(true);
  });

  it('creates projects and limits visibility to owners and members', async () => {
    const created = await http()
      .post('/api/projects')
      .set(auth(memberToken))
      .send({ code: 'alpha-project', name: 'Alpha Project', description: 'Member project' })
      .expect(201);
    projectId = created.body.id;
    expect(created.body).toMatchObject({ code: 'alpha-project', ownerId: memberId, memberCount: 1 });

    await http()
      .post('/api/projects')
      .set(auth(adminToken))
      .send({ code: 'admin-project', name: 'Admin Project' })
      .expect(201);

    const memberProjects = await http().get('/api/projects').set(auth(memberToken)).expect(200);
    expect(memberProjects.body.total).toBe(1);
    expect(memberProjects.body.items[0]).toMatchObject({ id: projectId, code: 'alpha-project' });

    const adminProjects = await http().get('/api/projects').set(auth(adminToken)).expect(200);
    expect(adminProjects.body.total).toBe(2);

    await http().get(`/api/projects/${projectId}`).set(auth(otherToken)).expect(404);
  });

  it('enforces project member roles', async () => {
    await http()
      .post(`/api/projects/${projectId}/members`)
      .set(auth(memberToken))
      .send({ userId: otherId, role: 'member' })
      .expect(201);

    const detail = await http().get(`/api/projects/${projectId}`).set(auth(otherToken)).expect(200);
    expect(detail.body.memberCount).toBe(2);

    const members = await http().get(`/api/projects/${projectId}/members`).set(auth(otherToken)).expect(200);
    expect(members.body).toHaveLength(2);
    expect(members.body[0]).toMatchObject({ userId: memberId, role: 'owner' });

    await http()
      .patch(`/api/projects/${projectId}`)
      .set(auth(otherToken))
      .send({ name: 'Unauthorized Rename' })
      .expect(403);

    await http()
      .patch(`/api/projects/${projectId}/members/${otherId}`)
      .set(auth(memberToken))
      .send({ role: 'admin' })
      .expect(200);

    await http()
      .patch(`/api/projects/${projectId}`)
      .set(auth(otherToken))
      .send({ name: 'Renamed By Project Admin' })
      .expect(200);

    await http()
      .patch(`/api/projects/${projectId}/members/${memberId}`)
      .set(auth(memberToken))
      .send({ role: 'member' })
      .expect(409);
  });

  it('protects the last administrator and users that still own projects', async () => {
    await http().patch(`/api/users/${adminId}`).set(auth(adminToken)).send({ status: 'disabled' }).expect(409);
    await http().delete(`/api/users/${adminId}`).set(auth(adminToken)).expect(409);
    await http().delete(`/api/users/${memberId}`).set(auth(adminToken)).expect(409);
  });

  it('supports self-service and administrator password resets', async () => {
    await http()
      .patch(`/api/users/${memberId}/password`)
      .set(auth(memberToken))
      .send({ currentPassword: 'WrongPass123!', newPassword: 'NewMemberPass123!' })
      .expect(401);

    await http()
      .patch(`/api/users/${memberId}/password`)
      .set(auth(memberToken))
      .send({ currentPassword: 'MemberPass123!', newPassword: 'NewMemberPass123!' })
      .expect(204);

    await http()
      .post('/api/auth/login')
      .send({ identifier: 'member.one', password: 'MemberPass123!' })
      .expect(401);

    memberToken = (await http()
      .post('/api/auth/login')
      .send({ identifier: 'member.one', password: 'NewMemberPass123!' })
      .expect(200)).body.accessToken;

    await http()
      .patch(`/api/users/${otherId}/password`)
      .set(auth(adminToken))
      .send({ newPassword: 'ResetPass123!' })
      .expect(204);
    await http()
      .post('/api/auth/login')
      .send({ identifier: 'member.two', password: 'ResetPass123!' })
      .expect(200);
  });

  it('soft deletes projects and removes them from listings', async () => {
    await http().delete(`/api/projects/${projectId}`).set(auth(memberToken)).expect(204);
    await http().get(`/api/projects/${projectId}`).set(auth(memberToken)).expect(404);

    const projects = await http().get('/api/projects').set(auth(memberToken)).expect(200);
    expect(projects.body.total).toBe(0);
  });
});
