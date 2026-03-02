using System;
using System.Diagnostics;
using System.IO;

namespace WarehouseLauncher
{
    class Program
    {
        static void Main(string[] args)
        {
            Console.Title = "Warehouse Digital Twin Launcher";
            Console.WriteLine("============================================");
            Console.WriteLine("    Warehouse Digital Twin Launcher");
            Console.WriteLine("============================================");
            Console.WriteLine();

            try
            {
                string scriptPath = Path.Combine(AppDomain.CurrentDomain.BaseDirectory, "warehouse-launcher.ps1");
                
                if (!File.Exists(scriptPath))
                {
                    Console.WriteLine($"[ERROR] PowerShell script not found: {scriptPath}");
                    Console.WriteLine("Press any key to exit...");
                    Console.ReadKey();
                    Environment.Exit(1);
                }

                ProcessStartInfo startInfo = new ProcessStartInfo
                {
                    FileName = "powershell.exe",
                    Arguments = $"-NoProfile -ExecutionPolicy Bypass -File \"{scriptPath}\"",
                    UseShellExecute = false,
                    RedirectStandardOutput = true,
                    RedirectStandardError = true,
                    CreateNoWindow = false
                };

                using (Process process = Process.Start(startInfo))
                {
                    // Read output in real-time
                    process.OutputDataReceived += (sender, e) =>
                    {
                        if (!string.IsNullOrEmpty(e.Data))
                            Console.WriteLine(e.Data);
                    };

                    process.ErrorDataReceived += (sender, e) =>
                    {
                        if (!string.IsNullOrEmpty(e.Data))
                            Console.WriteLine($"[ERROR] {e.Data}");
                    };

                    process.BeginOutputReadLine();
                    process.BeginErrorReadLine();
                    process.WaitForExit();

                    if (process.ExitCode != 0)
                    {
                        Console.WriteLine($"[ERROR] Launcher failed with exit code {process.ExitCode}");
                        Console.WriteLine("Press any key to exit...");
                        Console.ReadKey();
                        Environment.Exit(process.ExitCode);
                    }
                }
            }
            catch (Exception ex)
            {
                Console.WriteLine($"[ERROR] Unexpected error: {ex.Message}");
                Console.WriteLine("Press any key to exit...");
                Console.ReadKey();
                Environment.Exit(1);
            }
        }
    }
}