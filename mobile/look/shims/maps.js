// Web stand-in for react-native-maps: a plain dark grid where the map would be,
// so the layout around it renders. Markers and lines draw nothing.
import React, { forwardRef, useImperativeHandle } from 'react';
import { View, Text } from 'react-native';

const MapView = forwardRef(function MapView({ style, children }, ref) {
  useImperativeHandle(ref, () => ({
    fitToCoordinates() {}, animateToRegion() {}, animateCamera() {}, fitToElements() {}, fitToSuppliedMarkers() {},
    getCamera: async () => ({ center: { latitude: 0, longitude: 0 }, zoom: 10, heading: 0, pitch: 0 }),
  }));
  return (
    <View style={[{ backgroundColor: '#1d2230', overflow: 'hidden' }, style]}>
      <View
        pointerEvents="none"
        style={{
          position: 'absolute', top: 0, left: 0, right: 0, bottom: 0,
          backgroundImage: 'linear-gradient(rgba(255,255,255,.06) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,.06) 1px, transparent 1px)',
          backgroundSize: '32px 32px',
        }}
      />
      <Text style={{ position: 'absolute', top: '45%', alignSelf: 'center', color: 'rgba(255,255,255,.35)', fontSize: 12 }}>map</Text>
      {children ? null : null}
    </View>
  );
});
export default MapView;
export const Marker = () => null;
export const Polyline = () => null;
export const Polygon = () => null;
export const Circle = () => null;
export const Callout = () => null;
export const PROVIDER_DEFAULT = undefined;
export const PROVIDER_GOOGLE = 'google';
