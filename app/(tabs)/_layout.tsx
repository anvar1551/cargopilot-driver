import { Ionicons } from "@expo/vector-icons";
import { StatusBar as ExpoStatusBar } from "expo-status-bar";
import { Tabs, useRouter } from "expo-router";
import { Platform, StatusBar as RNStatusBar, Text, View } from "react-native";
import { useI18n } from "@/components/i18n/I18nProvider";
import { useAppTheme } from "@/components/theme/ThemeProvider";
import { useDriverLiveLocationHeartbeat } from "@/lib/driverLiveLocation";
import { useDriverNotifications } from "@/lib/notifications";

export default function TabsLayout() {
  const { t } = useI18n();
  const { palette, resolvedTheme } = useAppTheme();
  const router = useRouter();
  const { unreadCount } = useDriverNotifications();
  const topPad = Platform.OS === "android" ? (RNStatusBar.currentHeight ?? 0) : 0;

  useDriverLiveLocationHeartbeat();

  return (
    <View style={{ flex: 1, paddingTop: topPad, backgroundColor: palette.background }}>
      <ExpoStatusBar
        style={resolvedTheme === "dark" ? "light" : "dark"}
        backgroundColor={palette.background}
        translucent={false}
      />
      <Tabs
        screenOptions={{
          headerShown: false,
          tabBarShowLabel: false,
          sceneStyle: { backgroundColor: palette.background },
          tabBarHideOnKeyboard: true,

          tabBarActiveTintColor: palette.primary,
          tabBarInactiveTintColor: palette.textMuted,

          tabBarStyle: {
            position: "absolute",
            left: 16,
            right: 16,
            bottom: Platform.OS === "ios" ? 14 : 8,

            height: 68,
            paddingTop: 10,

            borderRadius: 24,
            backgroundColor: palette.tabBar,
            borderTopWidth: 1,
            borderWidth: 1,
            borderColor: palette.tabBarBorder,

            shadowColor: palette.shadow,
            shadowOpacity: 0.32,
            shadowRadius: 22,
            shadowOffset: { width: 0, height: 10 },

            elevation: 12,
          },
        }}
      >
        <Tabs.Screen
          name="index"
          options={{
            title: "My work",
            tabBarIcon: ({ color, size, focused }) => (
              <Ionicons
                name={focused ? "home" : "home-outline"}
                size={size}
                color={color}
              />
            ),
          }}
        />

        <Tabs.Screen
          name="orders"
          listeners={{
            tabPress: (event) => {
              event.preventDefault();
              router.replace("/orders");
            },
          }}
          options={{
            title: "My work",
            href: null,
            tabBarIcon: ({ color, size, focused }) => (
              <Ionicons
                name={focused ? "list" : "list-outline"}
                size={size}
                color={color}
              />
            ),
          }}
        />

        <Tabs.Screen
          name="scan"
          options={{
            title: t("tabs.scan"),
            tabBarIcon: ({ focused }) => (
              <Ionicons
                name={focused ? "scan" : "scan-outline"}
                size={23}
                color="white"
              />
            ),
            tabBarItemStyle: {
              marginTop: -22,
            },
            tabBarIconStyle: {
              width: 54,
              height: 54,
              borderRadius: 20,
              backgroundColor: palette.primary,
              alignItems: "center",
              justifyContent: "center",
              borderWidth: 1,
              borderColor: "rgba(255,255,255,0.25)",
            },
          }}
        />

        <Tabs.Screen
          name="alerts"
          options={{
            title: t("tabs.alerts"),
            tabBarIcon: ({ color, size, focused }) => (
              <View>
                <Ionicons
                  name={focused ? "notifications" : "notifications-outline"}
                  size={size}
                  color={color}
                />
                {unreadCount > 0 ? (
                  <View
                    style={{
                      position: "absolute",
                      right: -8,
                      top: -6,
                      minWidth: 16,
                      height: 16,
                      borderRadius: 99,
                      paddingHorizontal: 3,
                      backgroundColor: palette.danger,
                      borderWidth: 1,
                      borderColor: "rgba(255,255,255,0.35)",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    <Text
                      style={{
                        color: "#FFFFFF",
                        fontSize: 9,
                        lineHeight: 10,
                        fontWeight: "900",
                      }}
                    >
                      {unreadCount > 99 ? "99+" : String(unreadCount)}
                    </Text>
                  </View>
                ) : null}
              </View>
            ),
          }}
        />

        <Tabs.Screen
          name="profile"
          options={{
            title: t("tabs.profile"),
            tabBarIcon: ({ color, size, focused }) => (
              <Ionicons
                name={focused ? "person" : "person-outline"}
                size={size}
                color={color}
              />
            ),
          }}
        />

      </Tabs>
    </View>
  );
}
