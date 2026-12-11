import UserTransformer from '#transformers/user_transformer'
import { updateProfileValidator } from '#validators/user'
import type { HttpContext } from '@adonisjs/core/http'

export default class ProfileController {
  async show({ auth, serialize }: HttpContext) {
    return serialize(UserTransformer.transform(auth.getUserOrFail()))
  }

  /** The signed-in user's own name. */
  async update({ auth, request, serialize }: HttpContext) {
    const user = auth.getUserOrFail()
    const { fullName } = await request.validateUsing(updateProfileValidator)
    user.fullName = fullName
    await user.save()
    return serialize(UserTransformer.transform(user))
  }
}
