import React from "react";
import {SafeAreaProvider} from "react-native-safe-area-context";
import {NativeClinicApp} from "./native-clinic";
export default function ClinicApp(){return <SafeAreaProvider><NativeClinicApp/></SafeAreaProvider>}
