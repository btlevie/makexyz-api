import Admin from '#models/admin'
import User from '#models/user'
import { BaseSeeder } from '@adonisjs/lucid/seeders'
import string from '@adonisjs/core/helpers/string'

/**
 * The first admins - every later admin comes through an admin invitation.
 * Admin status is an `admins` row, not a role on the user.
 */
export default class extends BaseSeeder {
  async run() {
    const users = await User.updateOrCreateMany('email', [
      {
        email: 'ben@makexyz.com',
        password: 'password',
        fullName: 'Ben Levie',
        uuid: string.uuid(),
      },
      {
        email: 'anson@makexyz.com',
        password: 'password',
        fullName: 'Anson Wing',
        uuid: string.uuid(),
      },
    ])

    for (const user of users) {
      await Admin.firstOrCreate({ userId: user.id }, { userId: user.id, uuid: string.uuid() })
    }
  }
}
