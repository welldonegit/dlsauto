import type { Access, CollectionConfig, FieldAccess } from 'payload'
import { GROUP } from '../groups'

const isAdmin: Access = ({ req: { user } }) => user?.role === 'admin'
const isAdminField: FieldAccess = ({ req: { user } }) => user?.role === 'admin'

export const Users: CollectionConfig = {
  slug: 'users',
  labels: { singular: 'Користувач', plural: 'Користувачі' },
  admin: {
    useAsTitle: 'email',
    defaultColumns: ['name', 'email', 'role'],
    group: GROUP.service,
  },
  auth: true,
  access: {
    // Only admins manage the user list; everyone authenticated can read.
    create: isAdmin,
    delete: isAdmin,
    read: ({ req: { user } }) => Boolean(user),
    // Admins update anyone; a manager may update only their own record.
    update: ({ req: { user } }) => {
      if (!user) return false
      if (user.role === 'admin') return true
      return { id: { equals: user.id } }
    },
  },
  fields: [
    {
      name: 'name',
      type: 'text',
      label: 'Імʼя',
    },
    {
      name: 'role',
      type: 'select',
      required: true,
      defaultValue: 'manager',
      label: 'Роль',
      options: [
        { label: 'Адміністратор', value: 'admin' },
        { label: 'Менеджер', value: 'manager' },
      ],
      admin: {
        description:
          'Адміністратор може все, зокрема налаштування й користувачів. Менеджер — товари, замовлення, заявки, відгуки, банери.',
      },
      access: {
        // Only admins may grant or change roles.
        create: isAdminField,
        update: isAdminField,
      },
    },
  ],
}
