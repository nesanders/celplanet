// Hand-picked squares with good skating: dense streets, plazas, bridges, hills or water.
export interface Place { name: string; sub: string; lat: number; lon: number }

export const PLACES: Place[] = [
  { name: 'Shibuya', sub: 'Tokyo, Japan', lat: 35.6595, lon: 139.7005 },
  { name: 'Times Square', sub: 'New York, USA', lat: 40.758, lon: -73.9855 },
  { name: 'MACBA', sub: 'Barcelona, Spain', lat: 41.3833, lon: 2.1667 },
  { name: 'Southbank', sub: 'London, UK', lat: 51.5065, lon: -0.1165 },
  { name: 'Venice Beach', sub: 'Los Angeles, USA', lat: 33.985, lon: -118.4695 },
  { name: 'Embarcadero', sub: 'San Francisco, USA', lat: 37.7955, lon: -122.3937 },
  { name: 'République', sub: 'Paris, France', lat: 48.8675, lon: 2.3637 },
  { name: 'Mong Kok', sub: 'Hong Kong', lat: 22.3193, lon: 114.1694 },
  { name: 'Gangnam', sub: 'Seoul, South Korea', lat: 37.4979, lon: 127.0276 },
  { name: 'Copacabana', sub: 'Rio de Janeiro, Brazil', lat: -22.9711, lon: -43.1822 },
  { name: 'Circular Quay', sub: 'Sydney, Australia', lat: -33.8611, lon: 151.2111 },
  { name: 'Alexanderplatz', sub: 'Berlin, Germany', lat: 52.5219, lon: 13.4132 },
  { name: 'The Loop', sub: 'Chicago, USA', lat: 41.8819, lon: -87.6278 },
  { name: 'Zócalo', sub: 'Mexico City, Mexico', lat: 19.4326, lon: -99.1332 },
  { name: 'Marina Bay', sub: 'Singapore', lat: 1.2834, lon: 103.8607 },
  { name: 'Taksim', sub: 'Istanbul, Türkiye', lat: 41.0369, lon: 28.985 },
  { name: 'Dotonbori', sub: 'Osaka, Japan', lat: 34.6687, lon: 135.5013 },
  { name: 'Canals', sub: 'Amsterdam, Netherlands', lat: 52.3731, lon: 4.8926 },
  { name: 'Obelisco', sub: 'Buenos Aires, Argentina', lat: -34.6037, lon: -58.3816 },
  { name: 'Colosseo', sub: 'Rome, Italy', lat: 41.8902, lon: 12.4922 },
  { name: 'Downtown', sub: 'Vancouver, Canada', lat: 49.2827, lon: -123.1207 },
  { name: 'Fort', sub: 'Mumbai, India', lat: 18.9322, lon: 72.8335 },
  { name: 'City Bowl', sub: 'Cape Town, South Africa', lat: -33.9249, lon: 18.4241 },
  { name: 'Lalbagh', sub: 'Bengaluru, India', lat: 12.9716, lon: 77.5946 },
];
