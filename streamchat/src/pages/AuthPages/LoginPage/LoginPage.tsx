import { useState } from "react";
import { ArrowLeft, Eye, EyeOff, Lock, User, Shield } from "lucide-react";
import { useNavigate, Link, useLocation } from "react-router-dom";
import audienceImg from "../../../assets/img/audienceImg.png";

import { useForm, type FieldErrors } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import * as z from "zod";
import { useLogin } from "../../../hooks/auth/useLogin";
import { showFormValidationToast } from "@/lib/formToast";

// Defining validation schema
const LoginSchema = z.object({
  email: z
    .string()
    .trim()
    .min(1, "Email is required")
    .email("Invalid email address"),
  password: z
    .string()
    .min(1, "Password is required")
    .min(8, "Password must be at least 8 characters"),
});

type LoginFormData = z.infer<typeof LoginSchema>;

const LoginPage = () => {
  const {login} = useLogin();
  const navigate = useNavigate();
  const location = useLocation();
  const [userType, setUserType] = useState<"user" | "admin">("user");
  const [showPassword, setShowPassword] = useState<boolean>(false);

  const {
    register,
    handleSubmit,
    clearErrors,
    formState: { errors, isSubmitting },
  } = useForm<LoginFormData>({
    resolver: zodResolver(LoginSchema),
    defaultValues: {
      email: "",
      password: "",
    },
  });

  const onSubmit = async (data: LoginFormData) => {
    await login(data);
  };

  const onInvalid = (formErrors: FieldErrors<LoginFormData>) => {
    showFormValidationToast(formErrors);
  };

  return (
    <div className={`relative min-h-dvh bg-black overflow-x-hidden`}>
      {/* Background Image */}
      <div className="fixed inset-0">
        <img
          src={audienceImg}
          alt="Login Background"
          className="w-full h-full object-cover"
        />
        <div className="absolute inset-0 bg-black/60"></div>
      </div>

      {/* Content */}
      <div className="relative z-10 min-h-dvh flex items-center justify-center px-4 py-6 sm:py-8">
        <div className="w-full max-w-md">
          {/* Back Button */}
          <button
            onClick={() => navigate("/")}
            className="mb-3 flex items-center text-white hover:text-gray-300 transition-colors cursor-pointer"
          >
            <ArrowLeft size={20} className="mr-2" />
            Back
          </button>

          {/* Login Card */}
          <div
            className={`bg-black/40 border border-gray-400/70 backdrop-blur-md rounded-2xl shadow-2xl p-5 sm:p-8`}
          >
            {/* Header */}
            <div className="text-center mb-8">
              <div className="flex justify-center mb-4">
                <div className="w-16 h-16 bg-linear-to-r from-red-500 to-purple-600 rounded-full flex items-center justify-center">
                  <span className="text-white font-bold text-xl">SC</span>
                </div>
              </div>
              <h1 className="text-2xl text-white font-bold mb-2">
                Welcome Back
              </h1>
              <p className={`text-gray-400`}>
                Sign in to your StreamChat account
              </p>
            </div>

            {/* User Type Selection */}
            <div className="mb-6">
              <label className="block text-sm text-white font-medium mb-3">
                Sign in as:
              </label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setUserType("user")}
                  className={`p-3 rounded-lg border-2 transition-all duration-200 ${
                    userType === "user"
                      ? "border-red-500 bg-red-50 text-red-700"
                      : "border-gray-400 bg-transparent text-gray-300 hover:border-gray-500 hover:cursor-pointer"
                  }`}
                >
                  <User className="w-6 h-6 mx-auto mb-2" />
                  <span className="text-sm font-medium">User</span>
                </button>
                <button
                  type="button"
                  onClick={() => setUserType("admin")}
                  className={`p-3 rounded-lg border-2 transition-all duration-200 ${
                    userType === "admin"
                      ? "border-purple-500 bg-purple-50 text-purple-700"
                      : "border-gray-400 bg-transparent text-gray-300 hover:border-gray-500 hover:cursor-pointer"
                  }`}
                >
                  <Shield className="w-6 h-6 mx-auto mb-2" />
                  <span className="text-sm font-medium">Admin</span>
                </button>
              </div>
            </div>

            {/* Login Form */}
            <form onSubmit={handleSubmit(onSubmit, onInvalid)} noValidate className="space-y-6">
              {/* Email Field */}
              <div>
                <label
                  htmlFor="email"
                  className="block text-sm text-white font-medium mb-2"
                >
                  Email Address
                </label>
                <div className="relative">
                  <User
                    className={`absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 ${
                      errors.email
                        ? "text-red-500" // Highlight icon red on error
                        : "text-gray-300"
                    }`}
                  />
                  <input
                    id="email"
                    type="email"
                    {...register("email")} // Replaces name, value, and onChange
                    onClick={() => clearErrors("email")}
                    aria-invalid={errors.email ? "true" : "false"}
                    placeholder="Enter your email"
                    className={`w-full pl-10 pr-4 py-3 rounded-lg border bg-transparent border-gray-400 text-base sm:text-sm text-white placeholder-gray-300 ${
                      userType === "user"
                        ? "focus:border-red-500"
                        : "focus:border-purple-700"
                    } focus:outline-none focus:ring-2 focus:ring-red-500/20 transition-colors`}
                  />
                </div>

                {/* Error Message */}
                {errors.email && (
                  <p className="mt-1 text-sm text-red-500 font-medium">
                    {errors.email.message}
                  </p>
                )}
              </div>

              {/* Password Field */}
              <div>
                <label
                  htmlFor="password"
                  className="block text-sm text-white font-medium mb-2"
                >
                  Password
                </label>
                <div className="relative">
                  <Lock
                    className={`absolute left-3 top-1/2 transform -translate-y-1/2 w-5 h-5 ${
                      errors.password ? "text-red-500" : "text-gray-300"
                    }`}
                  />
                  <input
                    id="password"
                    type={showPassword ? "text" : "password"}
                    {...register("password")}
                    onClick={() => clearErrors("password")}
                    aria-invalid={errors.password ? "true" : "false"}
                    placeholder="Enter your password"
                    className={`w-full pl-10 pr-12 py-3 rounded-lg border bg-transparent border-gray-400 text-base sm:text-sm text-white placeholder-gray-300 ${
                      userType === "user"
                        ? "focus:border-red-500"
                        : "focus:border-purple-700"
                    } focus:outline-none focus:ring-2 focus:ring-red-500/20 transition-colors`}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className={`absolute right-3 top-1/2 transform -translate-y-1/2 text-gray-400 hover:text-gray-300 hover:cursor-pointer transition-colors focus:outline-none`}
                  >
                    {showPassword ? <EyeOff size={20} /> : <Eye size={20} />}
                  </button>
                </div>

                {/* Error Message Display */}
                {errors.password && (
                  <p className="mt-1 text-sm text-red-500 font-medium">
                    {errors.password.message}
                  </p>
                )}
              </div>

              {/* Remember Me & Forgot Password */}
              {/* <div className="flex items-center justify-end">
                <label className="flex items-center">
                  <input
                    type="checkbox"
                    className="w-4 h-4 text-red-600 bg-gray-100 border-gray-300 rounded focus:ring-red-500 focus:ring-2"
                  />
                  <span className={`ml-2 text-sm text-gray-300`}>
                    Remember me
                  </span>
                </label>
                <Link
                  to="/forgot-password"
                  className="text-sm text-red-600 hover:text-red-500 transition-colors"
                >
                  Forgot password?
                </Link>
              </div> */}

              {/* Submit Button */}
              <button
                type="submit"
                disabled={isSubmitting}
                className={`w-full py-3 px-4 rounded-lg font-semibold text-white transition-all duration-200 active:scale-[0.98] sm:hover:scale-[1.02] hover:cursor-pointer ${
                  userType === "admin"
                    ? "bg-linear-to-r from-purple-600 to-purple-700 hover:from-purple-700 hover:to-purple-800"
                    : "bg-linear-to-r from-red-600 to-red-700 hover:from-red-700 hover:to-red-800"
                } shadow-lg hover:shadow-xl`}
              >
                {isSubmitting ? (
                  "Logging in..."
                ) : (
                  <>Sign In as {userType === "admin" ? "Admin" : "User"}</>
                )}
              </button>
            </form>

            {/* Divider */}
            <div className="my-6">
              <div className="flex justify-center items-center">
                <span className={`px-2 text-sm bg-transparent text-gray-300`}>
                  Don't have an account?
                </span>
              </div>
            </div>

            {/* Sign Up Link */}
            <Link
              to={`/signup${location.search}`}
              className={`block w-full text-center py-3 px-4 rounded-lg border-2 font-semibold transition-all duration-200
                border-gray-600 text-gray-300 hover:border-gray-500
              `}
            >
              Create New Account
            </Link>
          </div>
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
