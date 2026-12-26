// The missions' icons: one filled path each in a 24 x 24 box. The same shape is on the start card, on the buttons, on the city map, on the
// small map and over the glowing ring in the street, so a player knows a mission by it without reading.
export const ICONS = Object.freeze({
  // a car that flies along, with the wind behind it
  getaway: 'M1 8h4v1.6H1zM0 12h3.4v1.6H0zM1.4 16h2.2v1.6H1.4zM8.6 7.4h6c1 0 1.8.4 2.4 1.2l2 2.7 2.6.7c1.4.4 2.4 1.6 2.4 3v1.9h-1.9a2.7 2.7 0 0 1-5.3 0h-5a2.7 2.7 0 0 1-5.3 0H5v-4.2c0-.5.1-.9.3-1.300l1-2.600C6.800 8 7.600 7.400 8.600 7.400zm.4 1.900-.9 2.400h3.700V9.300zm4.500 0v2.400h3l-1.300-1.800a1.500 1.500 0 0 0-1.200-.600zM9.100 15.100a1.300 1.300 0 1 0 0 2.600 1.300 1.300 0 0 0 0-2.600zm10.300 0a1.300 1.300 0 1 0 0 2.600 1.300 1.300 0 0 0 0-2.600z',
  // a car from the front, a sensor on its roof and nobody at the wheel
  robotaxi: 'M10 1.500h4v2h-1v1.500h2.700c1 0 1.900.6 2.200 1.600l1.200 3.500c1.100.4 1.900 1.500 1.900 2.700v6.700h-1.500v1.500a1.500 1.500 0 0 1-3 0v-1.500h-9v1.500a1.500 1.500 0 0 1-3 0v-1.500H3v-6.700c0-1.200.8-2.300 1.900-2.700l1.200-3.500C6.400 5.600 7.300 5 8.300 5H11V3.500h-1zM8.500 7 7.300 10h9.400l-1.200-3zM7 12.500a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400zm10 0a1.700 1.700 0 1 0 0 3.400 1.700 1.700 0 0 0 0-3.400z',
  // a round bomb with a burning fuse
  bomb: 'M10 7.200a8 8 0 1 0 6.300 6.800 8 8 0 0 0-1.700-4l1.300-1.300-2.500-2.500-1.100 1.100A8 8 0 0 0 10 7.200zM6.200 13.200a3.700 3.700 0 0 1 3.300-2.700v1.700a2 2 0 0 0-1.700 1.400zM15 5.600l1.200-1.200a2.600 2.600 0 0 1 3.300-.3l-.9 1.400a1 1 0 0 0-1.200.1l-1.200 1.200zM20.400.6l.6 2 2 .6-2 .6-.6 2-.6-2-2-.6 2-.6z',
  // a robot's head with two eyes that glow
  robot: 'M11.200 1h1.600v3.200H17A3 3 0 0 1 20 7.200v7.600a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3V7.200a3 3 0 0 1 3-3h4.200zM8.600 8.200a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm6.800 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zM8 14.200v1.600h8v-1.600zM1 8.500h1.800v5H1zm20.200 0H23v5h-1.800zM7 19.300h10V23H7z',
  // a boat on two waves
  boat: 'M11 2.500h2V5h3.500v4l3.700 1.300-2 5.700a4 4 0 0 1-2.200-.9 4 4 0 0 1-4 .9 4 4 0 0 1-4-.9 4 4 0 0 1-2.200.9l-2-5.700L7.500 9V5H11zM9.500 7v1.300L12 7.400l2.500.9V7zM2 18.500a5 5 0 0 0 5-.4 5.500 5.500 0 0 0 5 .4 5.500 5.500 0 0 0 5-.4 5 5 0 0 0 5 .4v2a7 7 0 0 1-5-.3 7 7 0 0 1-5 .3 7 7 0 0 1-5-.3 7 7 0 0 1-5 .3z',
  // a skateboard, tipped up
  board: 'M20.900 2.600a1.400 1.400 0 0 1 .5 2l-1 1.600a4 4 0 0 1-1.200 1.200l-11 8a4 4 0 0 1-1.600.7l-3.400.7a1.400 1.400 0 0 1-.6-2.700l2.800-.6 11.500-8.400 1.300-2a1.400 1.400 0 0 1 2.700-.5zM8.700 16.800a2.300 2.300 0 1 1 0 4.600 2.300 2.300 0 0 1 0-4.600zm8.800-6.400a2.300 2.300 0 1 1 0 4.600 2.300 2.300 0 0 1 0-4.600z',
});
/** An icon as SVG text, in the color of the text around it. */
export const iconSvg = (name) => '<svg viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd" aria-hidden="true"><path d="' + (ICONS[name] ?? ICONS.getaway) + '"/></svg>';
