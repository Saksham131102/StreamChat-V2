import { useState } from "react";
import { toast } from "sonner";
import { useAuthContext } from "../../contexts/authContext";
import type { ILogin } from "../../types/ILogin";
import { loginAPI } from "@/api/auth";

export const useLogin = () => {
  const [error, setError] = useState<string | null>(null);
  const { setAuthUser } = useAuthContext();

  const login = async (data: ILogin) => {
    setError(null);

    // Basic frontend validation fallback
    if (!data.email || !data.password) {
      const msg = "Please fill out all fields.";
      setError(msg);
      toast.error(msg);
      return false;
    }

    try {
      const response = await loginAPI(data);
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
      toast.success(`Welcome back, ${mappedUser.username}!`);

      return true;
    } catch (err: any) {
      const rawMessage: string =
        err.response?.data?.error ||
        err.response?.data?.message ||
        "An error occurred during login. Please try again.";
      const errorMessage = rawMessage.charAt(0).toUpperCase() + rawMessage.slice(1);
      setError(errorMessage);
      toast.error(errorMessage);
      return false;
    }
  };

  return { login, error };
};
