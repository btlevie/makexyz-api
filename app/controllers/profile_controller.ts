import UserTransformer from '#transformers/user_transformer'
import { updateProfileValidator } from '#validators/user'
import type { HttpContext } from '@adonisjs/core/http'

export default class ProfileController {
  async show(ctx: HttpContext) {
    return ctx.serialize(UserTransformer.transform(ctx.auth.getUserOrFail(), ctx))
  }

  /** The signed-in user's own name. */
  async update(ctx: HttpContext) {
    const { auth, request, serialize } = ctx
    const user = auth.getUserOrFail()
    const { fullName } = await request.validateUsing(updateProfileValidator)
    user.fullName = fullName
    await user.save()
    return serialize(UserTransformer.transform(user, ctx))
  }
}
