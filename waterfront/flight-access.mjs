// Flight is available through explicit camera and QA links. All ordinary
// driving and walking menus, guides and collections use the same decision.
export function flightAvailable(params) {
  return params.get('fly') === '1' || params.get('enter') === 'flight' || params.has('qa');
}
