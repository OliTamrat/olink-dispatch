/**
 * A dark Google map for Android. iOS draws Apple Maps dark through
 * `userInterfaceStyle="dark"`, which Google Maps on Android ignores, so without
 * this the one light surface in a dark app is the map. Neutral greys so pins
 * and the route keep their colours; satellite view ignores it.
 */
export const DARK_MAP_STYLE = [
  { elementType: 'geometry', stylers: [{ color: '#1d1f24' }] },
  { elementType: 'labels.icon', stylers: [{ visibility: 'off' }] },
  { elementType: 'labels.text.fill', stylers: [{ color: '#9d978d' }] },
  { elementType: 'labels.text.stroke', stylers: [{ color: '#1d1f24' }] },
  { featureType: 'administrative', elementType: 'geometry.stroke', stylers: [{ color: '#3a3d45' }] },
  { featureType: 'administrative.locality', elementType: 'labels.text.fill', stylers: [{ color: '#cfcac2' }] },
  { featureType: 'poi', elementType: 'geometry', stylers: [{ color: '#23262c' }] },
  { featureType: 'poi.park', elementType: 'geometry', stylers: [{ color: '#1f2a24' }] },
  { featureType: 'road', elementType: 'geometry', stylers: [{ color: '#2c2f36' }] },
  { featureType: 'road', elementType: 'geometry.stroke', stylers: [{ color: '#17191d' }] },
  { featureType: 'road.highway', elementType: 'geometry', stylers: [{ color: '#3b3f48' }] },
  { featureType: 'road.highway', elementType: 'labels.text.fill', stylers: [{ color: '#cfcac2' }] },
  { featureType: 'transit', elementType: 'geometry', stylers: [{ color: '#25282e' }] },
  { featureType: 'water', elementType: 'geometry', stylers: [{ color: '#0f1720' }] },
  { featureType: 'water', elementType: 'labels.text.fill', stylers: [{ color: '#5d6470' }] },
];
