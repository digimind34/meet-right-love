import { View, Text } from "react-native";
import { tokens } from "@mrl/shared";
export default function App() {
  return (
    <View
      style={{
        flex: 1,
        backgroundColor: tokens.background,
        justifyContent: "center",
        padding: tokens.spacing * 4,
      }}
    >
      <Text style={{ fontSize: 32, color: tokens.accent }}>
        Meet Right Love
      </Text>
      <Text style={{ color: tokens.text }}>
        Toronto's Nigerian Christian community
      </Text>
    </View>
  );
}
