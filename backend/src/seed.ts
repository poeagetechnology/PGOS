import { PrismaClient } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { ALL_PERMISSIONS, ROLE_DEFS } from './common/permissions';
import { createDefaultPipeline } from './pipelines/default-pipeline';

export const GROUP_COMPANIES = [
  { name: 'Poeage Technology Private Limited', slug: 'poeage-technology' },
  { name: 'Poeage Builders', slug: 'poeage-builders' },
  { name: 'Poeage Hub', slug: 'poeage-hub' },
  { name: 'Poeage Nexus', slug: 'poeage-nexus' },
  { name: 'Poeage Digital Marketing', slug: 'poeage-digital-marketing' },
];

/** Idempotent: safe to run on every deploy. Roles and permissions are re-synced from code. */
export async function seedBase(prisma: PrismaClient, opts: { adminEmail: string; adminPassword: string }) {
  for (const key of ALL_PERMISSIONS) {
    await prisma.permission.upsert({ where: { key }, update: {}, create: { key } });
  }
  const perms = await prisma.permission.findMany();
  const permId = new Map(perms.map((p) => [p.key, p.id]));

  for (const def of ROLE_DEFS) {
    const role = await prisma.role.upsert({
      where: { key: def.key },
      update: { name: def.name, description: def.description, orgWide: def.orgWide },
      create: { key: def.key, name: def.name, description: def.description, orgWide: def.orgWide },
    });
    await prisma.$transaction([
      prisma.rolePermission.deleteMany({ where: { roleId: role.id } }),
      prisma.rolePermission.createMany({ data: def.permissions.map((p) => ({ roleId: role.id, permissionId: permId.get(p)! })) }),
    ]);
  }

  let org = await prisma.organization.findFirst();
  if (!org) org = await prisma.organization.create({ data: { name: 'Poeage Groups' } });

  for (const c of GROUP_COMPANIES) {
    if (await prisma.company.findUnique({ where: { slug: c.slug } })) continue;
    await prisma.$transaction(async (tx) => {
      const company = await tx.company.create({ data: { ...c, orgId: org!.id } });
      await createDefaultPipeline(tx, company.id);
    });
  }

  const email = opts.adminEmail.toLowerCase();
  if (!(await prisma.user.findUnique({ where: { email } }))) {
    const superAdmin = await prisma.role.findUniqueOrThrow({ where: { key: 'super_admin' } });
    await prisma.user.create({
      data: {
        orgId: org.id, email, name: 'Super Admin', passwordHash: await bcrypt.hash(opts.adminPassword, 12),
        userRoles: { create: { roleId: superAdmin.id, companyId: null } },
      },
    });
  }
  return org;
}
