import { createSessionBoundaryMiddleware } from "./sessionBoundary";
import { configureStore, combineReducers } from "@reduxjs/toolkit";
import membersReducer from "./slices/membersSlice";
import delegationsReducer from "./slices/delegationsSlice";
import volunteersReducer from "./slices/volunteersSlice";
import partnersReducer from "./slices/partnersSlice";
import vendorsReducer from "./slices/vendorsSlice";
import authReducer from "./slices/authSlice";
import galleryReducer from "./slices/gallerySlice";
import participantsReducer from "./slices/participantsSlice";
import communityReducer from "./slices/communitySlice";
import settingsReducer from "./slices/settingsSlice";

const domainReducer = combineReducers({
    auth: authReducer,
    members: membersReducer,
    delegations: delegationsReducer,
    volunteers: volunteersReducer,
    partners: partnersReducer,
    vendors: vendorsReducer,
    gallery: galleryReducer,
    participants: participantsReducer,
    community: communityReducer,
    settings: settingsReducer,
});

export const store = configureStore({
  reducer: (state, action) => domainReducer(action.type === 'auth/clearAccessToken' ? undefined : state, action),
  middleware: (getDefault) => getDefault().concat(createSessionBoundaryMiddleware()),
  devTools: process.env.NODE_ENV !== "production",
});

export default store;
