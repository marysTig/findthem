// Offline location dataset: countries with representative cities/regions.
// Used by the location selectors. Live providers can still be queried with free text.

const RAW = {
  'United States': [
    ['New York', 'New York'], ['Los Angeles', 'California'], ['Chicago', 'Illinois'], ['Houston', 'Texas'],
    ['Miami', 'Florida'], ['San Francisco', 'California'], ['Seattle', 'Washington'], ['Boston', 'Massachusetts'],
  ],
  'United Kingdom': [
    ['London', 'England'], ['Manchester', 'England'], ['Birmingham', 'England'], ['Leeds', 'England'],
    ['Glasgow', 'Scotland'], ['Edinburgh', 'Scotland'], ['Cardiff', 'Wales'], ['Belfast', 'Northern Ireland'],
  ],
  France: [
    ['Paris', 'Île-de-France'], ['Lyon', 'Auvergne-Rhône-Alpes'], ['Marseille', 'Provence-Alpes-Côte d’Azur'],
    ['Toulouse', 'Occitanie'], ['Bordeaux', 'Nouvelle-Aquitaine'], ['Lille', 'Hauts-de-France'], ['Nice', "Provence-Alpes-Côte d’Azur"],
  ],
  Germany: [
    ['Berlin', 'Berlin'], ['Munich', 'Bavaria'], ['Hamburg', 'Hamburg'], ['Cologne', 'North Rhine-Westphalia'],
    ['Frankfurt', 'Hesse'], ['Stuttgart', 'Baden-Württemberg'], ['Düsseldorf', 'North Rhine-Westphalia'],
  ],
  Spain: [
    ['Madrid', 'Community of Madrid'], ['Barcelona', 'Catalonia'], ['Valencia', 'Valencian Community'],
    ['Seville', 'Andalusia'], ['Bilbao', 'Basque Country'], ['Málaga', 'Andalusia'],
  ],
  Italy: [['Milan', 'Lombardy'], ['Rome', 'Lazio'], ['Turin', 'Piedmont'], ['Naples', 'Campania'], ['Bologna', 'Emilia-Romagna'], ['Florence', 'Tuscany']],
  Netherlands: [['Amsterdam', 'North Holland'], ['Rotterdam', 'South Holland'], ['Utrecht', 'Utrecht'], ['Eindhoven', 'North Brabant']],
  Belgium: [['Brussels', 'Brussels'], ['Antwerp', 'Flanders'], ['Ghent', 'Flanders'], ['Liège', 'Wallonia']],
  Switzerland: [['Zurich', 'Zurich'], ['Geneva', 'Geneva'], ['Basel', 'Basel-Stadt'], ['Lausanne', 'Vaud']],
  Austria: [['Vienna', 'Vienna'], ['Graz', 'Styria'], ['Salzburg', 'Salzburg'], ['Linz', 'Upper Austria']],
  Ireland: [['Dublin', 'Leinster'], ['Cork', 'Munster'], ['Galway', 'Connacht']],
  Portugal: [['Lisbon', 'Lisbon'], ['Porto', 'Porto'], ['Braga', 'Braga'], ['Faro', 'Algarve']],
  Sweden: [['Stockholm', 'Stockholm'], ['Gothenburg', 'Västra Götaland'], ['Malmö', 'Skåne']],
  Norway: [['Oslo', 'Oslo'], ['Bergen', 'Vestland'], ['Trondheim', 'Trøndelag']],
  Denmark: [['Copenhagen', 'Capital Region'], ['Aarhus', 'Central Denmark'], ['Odense', 'Southern Denmark']],
  Finland: [['Helsinki', 'Uusimaa'], ['Tampere', 'Pirkanmaa'], ['Turku', 'Southwest Finland']],
  Poland: [['Warsaw', 'Masovia'], ['Kraków', 'Lesser Poland'], ['Wrocław', 'Lower Silesia'], ['Gdańsk', 'Pomerania']],
  Czechia: [['Prague', 'Prague'], ['Brno', 'South Moravia'], ['Ostrava', 'Moravian-Silesian']],
  Romania: [['Bucharest', 'Bucharest'], ['Cluj-Napoca', 'Cluj'], ['Timișoara', 'Timiș']],
  Greece: [['Athens', 'Attica'], ['Thessaloniki', 'Central Macedonia'], ['Heraklion', 'Crete']],
  Turkey: [['Istanbul', 'Istanbul'], ['Ankara', 'Ankara'], ['Izmir', 'Izmir'], ['Antalya', 'Antalya']],
  Russia: [['Moscow', 'Moscow'], ['Saint Petersburg', 'Saint Petersburg'], ['Novosibirsk', 'Novosibirsk']],
  Ukraine: [['Kyiv', 'Kyiv'], ['Lviv', 'Lviv'], ['Odesa', 'Odesa']],
  'United Arab Emirates': [['Dubai', 'Dubai'], ['Abu Dhabi', 'Abu Dhabi'], ['Sharjah', 'Sharjah']],
  'Saudi Arabia': [['Riyadh', 'Riyadh'], ['Jeddah', 'Makkah'], ['Dammam', 'Eastern Province']],
  Qatar: [['Doha', 'Doha']],
  Kuwait: [['Kuwait City', 'Al Asimah']],
  Bahrain: [['Manama', 'Capital']],
  Oman: [['Muscat', 'Muscat']],
  Jordan: [['Amman', 'Amman']],
  Lebanon: [['Beirut', 'Beirut']],
  Egypt: [['Cairo', 'Cairo'], ['Alexandria', 'Alexandria'], ['Giza', 'Giza']],
  Morocco: [['Casablanca', 'Casablanca-Settat'], ['Rabat', 'Rabat-Salé-Kénitra'], ['Marrakesh', 'Marrakesh-Safi']],
  Algeria: [['Algiers', 'Algiers'], ['Oran', 'Oran'], ['Constantine', 'Constantine'], ['Annaba', 'Annaba'], ['Sétif', 'Sétif']],
  Tunisia: [['Tunis', 'Tunis'], ['Sfax', 'Sfax'], ['Sousse', 'Sousse']],
  Libya: [['Tripoli', 'Tripoli'], ['Benghazi', 'Benghazi']],
  'South Africa': [['Johannesburg', 'Gauteng'], ['Cape Town', 'Western Cape'], ['Durban', 'KwaZulu-Natal'], ['Pretoria', 'Gauteng']],
  Nigeria: [['Lagos', 'Lagos'], ['Abuja', 'FCT'], ['Port Harcourt', 'Rivers']],
  Kenya: [['Nairobi', 'Nairobi'], ['Mombasa', 'Mombasa']],
  Ghana: [['Accra', 'Greater Accra'], ['Kumasi', 'Ashanti']],
  Ethiopia: [['Addis Ababa', 'Addis Ababa']],
  Senegal: [['Dakar', 'Dakar']],
  'Côte d’Ivoire': [['Abidjan', 'Abidjan'], ['Yamoussoukro', 'Yamoussoukro']],
  Canada: [['Toronto', 'Ontario'], ['Vancouver', 'British Columbia'], ['Montreal', 'Quebec'], ['Calgary', 'Alberta'], ['Ottawa', 'Ontario']],
  Mexico: [['Mexico City', 'Mexico City'], ['Guadalajara', 'Jalisco'], ['Monterrey', 'Nuevo León'], ['Cancún', 'Quintana Roo']],
  Brazil: [['São Paulo', 'São Paulo'], ['Rio de Janeiro', 'Rio de Janeiro'], ['Belo Horizonte', 'Minas Gerais'], ['Curitiba', 'Paraná']],
  Argentina: [['Buenos Aires', 'Buenos Aires'], ['Córdoba', 'Córdoba'], ['Rosario', 'Santa Fe']],
  Chile: [['Santiago', 'Santiago Metropolitan'], ['Valparaíso', 'Valparaíso']],
  Colombia: [['Bogotá', 'Bogotá'], ['Medellín', 'Antioquia'], ['Cali', 'Valle del Cauca']],
  Peru: [['Lima', 'Lima'], ['Arequipa', 'Arequipa']],
  'Dominican Republic': [['Santo Domingo', 'Distrito Nacional'], ['Santiago', 'Santiago']],
  'Puerto Rico': [['San Juan', 'San Juan']],
  Australia: [['Sydney', 'New South Wales'], ['Melbourne', 'Victoria'], ['Brisbane', 'Queensland'], ['Perth', 'Western Australia']],
  'New Zealand': [['Auckland', 'Auckland'], ['Wellington', 'Wellington'], ['Christchurch', 'Canterbury']],
  India: [['Mumbai', 'Maharashtra'], ['Delhi', 'Delhi'], ['Bengaluru', 'Karnataka'], ['Hyderabad', 'Telangana'], ['Chennai', 'Tamil Nadu']],
  Pakistan: [['Karachi', 'Sindh'], ['Lahore', 'Punjab'], ['Islamabad', 'Islamabad']],
  Bangladesh: [['Dhaka', 'Dhaka'], ['Chattogram', 'Chattogram']],
  China: [['Shanghai', 'Shanghai'], ['Beijing', 'Beijing'], ['Shenzhen', 'Guangdong'], ['Guangzhou', 'Guangdong']],
  Japan: [['Tokyo', 'Tokyo'], ['Osaka', 'Osaka'], ['Nagoya', 'Aichi'], ['Fukuoka', 'Fukuoka']],
  'South Korea': [['Seoul', 'Seoul'], ['Busan', 'Busan'], ['Incheon', 'Incheon']],
  Singapore: [['Singapore', 'Singapore']],
  Malaysia: [['Kuala Lumpur', 'Kuala Lumpur'], ['Penang', 'Penang'], ['Johor Bahru', 'Johor']],
  Thailand: [['Bangkok', 'Bangkok'], ['Chiang Mai', 'Chiang Mai'], ['Phuket', 'Phuket']],
  Vietnam: [['Ho Chi Minh City', 'Ho Chi Minh City'], ['Hanoi', 'Hanoi'], ['Da Nang', 'Da Nang']],
  Indonesia: [['Jakarta', 'Jakarta'], ['Surabaya', 'East Java'], ['Bali', 'Bali']],
  Philippines: [['Manila', 'Metro Manila'], ['Cebu City', 'Cebu'], ['Davao', 'Davao del Sur']],
  Israel: [['Tel Aviv', 'Tel Aviv'], ['Jerusalem', 'Jerusalem'], ['Haifa', 'Haifa']],
}

export const COUNTRIES = Object.entries(RAW).map(([name, cities]) => ({
  name,
  regions: [...new Set(cities.map(([, region]) => region))].sort(),
  cities: cities.map(([city, region]) => ({ city, region })),
}))

export function locationIndex() {
  return COUNTRIES.map((c) => ({ name: c.name, regions: c.regions, cities: c.cities }))
}

export function countryOf(name) {
  return COUNTRIES.find((c) => c.name === name) || null
}
