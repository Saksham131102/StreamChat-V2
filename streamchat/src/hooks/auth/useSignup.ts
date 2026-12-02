import { useState } from "react";
import { toast } from "sonner";
import { useAuthContext } from "../../contexts/authContext";
import type { ISignup } from "../../types/ISignup";
import { signupAPI } from "@/api/auth";


export const useSignup = () => {
  const [error, setError] = useState<string | null>(null);
  const { setAuthUser } = useAuthContext();

  const signup = async (data: ISignup) => {
    setError(null);

    // Basic frontend validation fallback
    if (!data.username || !data.email || !data.password || !data.confirmPassword) {
      const msg = "Please fill out all fields.";
      setError(msg);
      toast.error(msg);
      return false;
    }

    if (data.password !== data.confirmPassword) {
      const msg = "Passwords do not match.";
      setError(msg);
      toast.error(msg);
      return false;
    }

    if (data.password.length < 8) {
      const msg = "Password must be at least 8 characters.";
      setError(msg);
      toast.error(msg);
      return false;
    }

    try {
      const response = await signupAPI(data);
      const resData = response.data;

      // Extract the token and the user information
      const { accessToken, ...userData } = resData;

      const mappedUser = {
        _id: userData.id || userData._id,
        ...userData
      };

      // Persist the token
      localStorage.setItem("accessToken", accessToken);

      // Persist the user state (excluding access token based on our context logic)
      localStorage.setItem("user", JSON.stringify(mappedUser));
      
      // Update global context
      setAuthUser(mappedUser);
      toast.success(`Account created! Welcome, ${mappedUser.username}!`);

      return true;
    } catch (err: any) {
      const rawMessage: string =
        err.response?.data?.error ||
        err.response?.data?.message ||
        "An error occurred during signup. Please try again.";
      const errorMessage = rawMessage.charAt(0).toUpperCase() + rawMessage.slice(1);
      setError(errorMessage);
      toast.error(errorMessage);
      return false;
    }
  };

  return { signup, error };
};
