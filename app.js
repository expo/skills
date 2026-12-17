
import React from 'react';
import {
  View,
  Text,
  ScrollView,
  StyleSheet,
  TouchableOpacity
} from 'react-native';

const services = [
  '❄️ AC Repair',
  '🧊 Fridge Repair',
  '🍽️ Microwave Repair',
  '🫧 Washing Machine Repair'
];

export default function App() {
  return (
    <ScrollView style={styles.container}>
      <Text style={styles.title}>
        Quick Repair Service
      </Text>

      <Text style={styles.subtitle}>
        Home Appliance Repair at Your Doorstep
      </Text>

      <Text style={styles.heading}>
        Select Your Service
      </Text>

      {services.map((service, index) => (
        <TouchableOpacity
          key={index}
          style={styles.card}
          onPress={() => alert(service + ' Selected!')}
        >
          <Text style={styles.service}>
            {service}
          </Text>
          <Text style={styles.arrow}>Book Now →</Text>
        </TouchableOpacity>
      ))}

      <Text style={styles.footer}>
        Trusted Repair Services
      </Text>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: '#F2F6FC',
    padding: 20,
  },
  title: {
    fontSize: 27,
    fontWeight: 'bold',
    color: '#1465C0',
    marginTop: 35,
  },
  subtitle: {
    fontSize: 14,
    color: '#555',
    marginTop: 8,
  },
  heading: {
    fontSize: 20,
    fontWeight: 'bold',
    marginTop: 35,
    marginBottom: 15,
  },
  card: {
    backgroundColor: 'white',
    padding: 22,
    borderRadius: 14,
    marginBottom: 15,
  },
  service: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  arrow: {
    color: '#1465C0',
    marginTop: 12,
  },
  footer: {
    textAlign: 'center',
    marginTop: 25,
    marginBottom: 30,
    color: '#555',
  },
});
