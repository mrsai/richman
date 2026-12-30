export default {
  fetch(request, env) {
    return env.RICHMAN.fetch(request)
  },
}
